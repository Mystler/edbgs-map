import { Subscriber } from "zeromq";
import { inflateSync } from "zlib";
import { deleteCache, getCache, setCache } from "#lib/server/ValkeyCache.js";
import {
  calculatePPControlSegments,
  getCorrectedSegmentProgress,
  getCPToTierDrop,
  getDecayValue,
  getLastPPTickDate,
  segmentPercentToCP,
  segmentPercentToTotalCP,
} from "#lib/Powerplay.js";
import { type SpanshDumpPPData } from "../SpanshAPI";
import { logSnipe } from "./DB";
import { closeTo, equals } from "#lib/Helpers.ts";
import * as v from "valibot";

const EDDNMessageSchema = v.object({
  $schemaRef: v.string(),
  header: v.object({
    uploaderID: v.string(),
    softwareName: v.string(),
    softwareVersion: v.string(),
    gameversion: v.string(),
  }),
  message: v.unknown(),
});

const EDDNJournalMessageSchema = v.object({
  event: v.string(),
});

const EDDNPowerplayMessageSchema = v.object({
  event: v.union([v.literal("FSDJump"), v.literal("Location")]),
  timestamp: v.pipe(v.string(), v.isoTimestamp()),
  StarPos: v.pipe(v.array(v.number()), v.length(3)),
  StarSystem: v.string(),
  SystemAddress: v.number(),
  ControllingPower: v.optional(v.string()),
  Powers: v.optional(v.array(v.string())),
  PowerplayState: v.optional(v.string()),
  PowerplayStateControlProgress: v.optional(v.number()),
  PowerplayStateReinforcement: v.optional(v.number()),
  PowerplayStateUndermining: v.optional(v.number()),
  PowerplayConflictProgress: v.optional(
    v.array(
      v.object({
        Power: v.string(),
        ConflictProgress: v.number(),
      }),
    ),
  ),
  Population: v.number(),
});

let running = false;
let sock: Subscriber | undefined;
let lastMessage: Date | undefined;
// This tracks the most common game version to filter for. Seed with 5 instances of a default.
let requiredGameVersion = "";
const versionTrack: string[] = Array(4).fill("4.5.0.2");
trackVersion(versionTrack[0]);

function trackVersion(version: string) {
  // Ignore all legacy.
  if (!version.startsWith("4.")) return;
  versionTrack.push(version);
  // Track the last 200 versions for now.
  if (versionTrack.length > 200) {
    versionTrack.shift();
  }
  const mode = getModeVersion();
  if (mode !== requiredGameVersion) {
    console.log(`Setting expected game version to ${mode}`);
    requiredGameVersion = mode;
  }
}

function getModeVersion() {
  const frequencyMap: { [index: string]: number } = {};
  for (const version of versionTrack) {
    frequencyMap[version] = (frequencyMap[version] || 0) + 1;
  }
  let mode = "";
  let maxCount = 0;
  for (const [version, count] of Object.entries(frequencyMap)) {
    if (count > maxCount) {
      maxCount = count;
      mode = version;
    }
  }
  return mode;
}

export async function run() {
  if (running) return;
  running = true;
  runTimeoutCatcher();
  while (true) {
    lastMessage = new Date();
    await runEDDNListener();
  }
}

// Kill the socket if we haven't received any data in 5 minutes.
async function runTimeoutCatcher() {
  setInterval(async () => {
    const now = new Date();
    if (now.valueOf() - (lastMessage?.valueOf() ?? 0) > 300000) {
      console.log("No EDDN messages received in 5 minutes. Attempt restart!");
      sock?.close();
    }
  }, 300000);
}

async function runEDDNListener() {
  sock = new Subscriber();
  sock.connect("tcp://eddn.edcd.io:9500");
  //sock.connect("tcp://127.0.0.1:9500");
  sock.subscribe("");
  console.log("Worker connected to EDDN.");

  for await (const [msg] of sock) {
    if (!msg) continue;
    lastMessage = new Date();
    const raw = JSON.parse(inflateSync(msg).toString());
    const parsed = v.safeParse(EDDNMessageSchema, raw);
    if (!parsed.success) continue;
    const eddn = parsed.output;
    // Only listen to journal schema events
    if (eddn.$schemaRef !== "https://eddn.edcd.io/schemas/journal/1") continue;
    // Track and check for right game version
    if (eddn.header.gameversion) trackVersion(eddn.header.gameversion);
    if (eddn.header.gameversion !== requiredGameVersion) continue;

    // Regular journal event
    const message = v.safeParse(EDDNJournalMessageSchema, eddn.message);
    if (!message.success) continue;

    // Ignore events that are not expected to contain PP data
    if (message.output.event !== "FSDJump" && message.output.event !== "Location") continue;
    const ppMessage = v.safeParse(EDDNPowerplayMessageSchema, eddn.message);
    if (!ppMessage.success) {
      console.log(
        `Validation failure for PP Journal Event (sent by ${eddn.header.softwareName} v${eddn.header.softwareVersion} for game version ${eddn.header.gameversion}): ${JSON.stringify(ppMessage.issues)}`,
      );
      continue;
    }
    await processPPJournalMessage(ppMessage.output);
  }
  console.log("ZMQ runner exited! Restart initiating.");
}

/**
 * Process a Journal event with PP data. Returns true if good new data was processed as relevant and false if it was discarded.
 */
export async function processPPJournalMessage(
  data: v.InferOutput<typeof EDDNPowerplayMessageSchema>,
): Promise<boolean> {
  // Get event timestamp of the journal entry
  const date = new Date(data.timestamp);
  // Calculate latest PP tick, for re-use
  const lastPPTick = getLastPPTickDate();
  // Fix negative overflow
  if (data.PowerplayStateControlProgress && data.PowerplayStateControlProgress > 4000) {
    let scale = 120000; // Should never be reached/used.
    if (data.PowerplayState === "Exploited") {
      scale = 349999; // This makes math check out. Did not find the same to be true for the higher tiers.
    } else if (data.PowerplayState === "Fortified") {
      scale = 650000;
    } else if (data.PowerplayState === "Stronghold") {
      scale = 1000000;
    }
    data.PowerplayStateControlProgress -= 4294967295 / scale;
  }
  // Prune data down to PP target data in Spansh Format
  const ppData: SpanshDumpPPData = {
    date: data.timestamp,
    name: data.StarSystem,
    id64: data.SystemAddress,
    x: data.StarPos?.[0],
    y: data.StarPos?.[1],
    z: data.StarPos?.[2],
    controllingPower: data.ControllingPower,
    powerConflictProgress: data.PowerplayConflictProgress?.map((x) => {
      return { power: x.Power, progress: x.ConflictProgress };
    }),
    powerState: data.PowerplayState,
    powerStateControlProgress: data.PowerplayStateControlProgress,
    powerStateReinforcement: data.PowerplayStateReinforcement,
    powerStateUndermining: data.PowerplayStateUndermining,
    powers: data.Powers,
    population: data.Population,
  };
  // Grab existing cache
  const prevCache = await getCache(`edbgs-map:pp-alert:${data.SystemAddress}`);
  const prevData: SpanshDumpPPData | null = prevCache ? JSON.parse(prevCache) : null;
  const prevDate = prevData ? new Date(prevData.date) : null;
  // If we have a new cycle by clock, store latest state of previously calculated cycle start data as previous cycle data.
  if (prevData?.powerStateControlProgress !== undefined && prevDate && prevDate < lastPPTick) {
    ppData.lastCycleStart = prevData.cycleStart;
  } else if (prevData?.powerState === "Unoccupied" && prevDate && prevDate < lastPPTick) {
    // Reset last cycle start if last cycle was known to be in acquisition
    ppData.lastCycleStart = undefined;
  } else {
    // Otherwise, carry over existing previous cycle data.
    ppData.lastCycleStart = prevData?.lastCycleStart;
  }
  // Handle this cycle's start data for control systems
  if (ppData.powerStateControlProgress !== undefined) {
    const { startProgress, startBar, startTier, adjustedProgress, totalCP } = calculatePPControlSegments(ppData);
    if (
      !equals(startBar, ppData?.lastCycleStart?.startBar) &&
      adjustedProgress > -0.24 &&
      (adjustedProgress < 0.24 || getCorrectedSegmentProgress(totalCP, startTier) <= 1) &&
      !(
        // HACKY Exception: Do not update reverse calculation if we have negative tier progress and are witinh a percent of previous reverse calculations this cycle.
        // Negative progress seems to mess up reverse calculations on occasion. Hopefully this removes some edge cases that are worse then the edge cases from this hack.
        adjustedProgress < 0 &&
        prevDate &&
        prevDate > lastPPTick &&
        closeTo(startProgress, prevData?.cycleStart?.startProgress, 0.01)
      )
    ) {
      // Use reverse calculated start values, if the start marker moved compared to last cycle without tier cap being reached
      ppData.cycleStart = { startProgress, startBar, startTier };
    } else if (
      equals(startBar, ppData?.lastCycleStart?.startBar) &&
      !equals(startBar, prevData?.cycleStart?.startBar)
    ) {
      // We calculated a start bar that is the same as last cycle but we already had different data before. Discard as cache bug!
      return false;
    } else if (prevData?.cycleStart) {
      // Use stored data otherwise.
      ppData.cycleStart = prevData.cycleStart;
    }
  }
  // Handle cycle start data for acquisition systems
  if (ppData.powerConflictProgress !== undefined) {
    if (!prevData || prevData.powerState !== "Unoccupied") {
      // No previous data known or last known was Control means we assume 0 acquisition CP at start of cycle.
      ppData.powerConflictCycleStart = [];
    } else {
      if (prevDate && prevDate < lastPPTick) {
        // New Cycle data coming in, store old
        ppData.powerConflictCycleStart = prevData.powerConflictProgress;
      } else if (prevData.powerConflictCycleStart !== undefined) {
        // Same cycle, carry over stored info
        ppData.powerConflictCycleStart = prevData.powerConflictCycleStart;
      } else {
        // Missing store state. Start a new one mid cycle.
        ppData.powerConflictCycleStart = prevData.powerConflictProgress;
      }
    }
  }
  if (ppData.cycleStart && ppData.cycleStart.startTier === "Unoccupied") {
    return false; // Cache bug if we got a system that has unoccupied calculated start data
  }
  if (prevData && prevDate) {
    // Reject outdated data
    if (prevDate > date) return false; // Already got newer data (by timestamp)
    if (prevDate > lastPPTick) {
      // During the same cycle, control numbers are only allowed to go up.
      if (
        (ppData.powerStateReinforcement && ppData.powerStateReinforcement < (prevData.powerStateReinforcement ?? 0)) ||
        (ppData.powerStateUndermining && ppData.powerStateUndermining < (prevData.powerStateUndermining ?? 0))
      ) {
        // Unless cycle start value changed (compared to either last known or last cycle's last known).
        if (
          !ppData.cycleStart?.startBar ||
          ((ppData.cycleStart.startBar < 1 || (prevData.powerStateControlProgress ?? 0) < 1) && // Special exception for maxed SHs
            (equals(ppData.cycleStart.startBar, prevData.cycleStart?.startBar) ||
              equals(ppData.cycleStart.startBar, ppData.lastCycleStart?.startBar)))
        ) {
          return false; // Reinforcement or UM went down, skip
        }
      }
      if (
        ppData.powerConflictProgress &&
        ppData.powerConflictProgress.reduce((sum, x) => sum + x.progress, 0) <
          (prevData.powerConflictProgress?.reduce((sum, x) => sum + x.progress, 0) ?? 0)
      ) {
        return false; // Acquisition went down, skip
      }
      /*if (
        ppData.powerStateReinforcement === 0 &&
        ppData.powerStateUndermining === 0 &&
        prevData.powerConflictProgress?.some((x) => x.progress > 0)
      ) {
        return false; // We already picked up moving acquisition in prev data, so the 0 CP control now must be cache bug data. Skip.
      }*/
      if (
        ppData.powerConflictProgress &&
        ((prevData.powerStateReinforcement ?? 0) > 0 || (prevData.powerStateUndermining ?? 0) > 0) &&
        !ppData.powerConflictProgress.some((x) => x.progress > 0)
      ) {
        return false; // We already picked up moving control in prev data this cycle, so 0 acquisition data might be cache bug. Skip.
      }
      if (ppData.lastCycleStart && prevData.powerConflictProgress && ppData.powerStateReinforcement !== undefined) {
        return false; // Last cycle was known to be in control and we picked up acq info already, discard control system claim.
      }
      if (
        prevData?.controllingPower &&
        (prevData.cycleStart?.startBar ?? 0 > 0.25) &&
        prevData.lastCycleStart === undefined &&
        ppData.powerConflictProgress &&
        !ppData.powerConflictProgress.some((x) => x.progress > 0)
      ) {
        return false; // Skip if we believe last cycle was not controlled, but then we got control data, and then we got empty acq data again.
      }
      if (
        ppData.powerConflictProgress === undefined &&
        ppData.powerStateControlProgress === undefined &&
        (prevData.powerConflictProgress !== undefined || prevData.powerStateControlProgress !== undefined)
      ) {
        // Skip if we already got data this cycle and then get total absence of it. This may in edge cases cause systems that fall out of range
        // of anyone to not be detected as a drop until the next cycle, but this is unlikely enough that I prefer to have this around and exclude
        // cache bug weirdnesses that occurs more often.
        return false;
      }
    } else {
      // Prev data was definitely last cycle
      if (
        date.getTime() - lastPPTick.getTime() < 172_800_000 && // Arbitrary limiting this to 48h after EOC
        prevData.powerConflictProgress?.some((x) => x.progress > 0) &&
        !prevData.powerConflictProgress.some((x) => x.progress >= 1) &&
        ppData.powerConflictProgress !== undefined &&
        (ppData.powerConflictProgress.reduce((sum, x) => sum + x.progress, 0) ?? 0) <
          prevData.powerConflictProgress.reduce((sum, x) => sum + x.progress, 0)
      ) {
        // Acquisition went down over EOC.
        return false;
      }
    }
  }
  // Do some data analysis if a snipe may have happened and log it asynchronously.
  checkForSnipe(prevData, ppData, lastPPTick);
  // PP Alert filter. Used to filter here but now we log all if any progress and filter on the view. Naming is legacy.
  if (
    (ppData.powerStateReinforcement !== undefined && ppData.powerStateUndermining !== undefined) || // Control system
    (ppData.powerConflictProgress?.length ?? 0) > 0 // Acquisition
  ) {
    // Store system
    setCache(`edbgs-map:pp-alert:${ppData.id64}`, JSON.stringify(ppData));
    return true;
  } else if (
    (ppData.powerState === undefined || ppData.powerState === "Unoccupied") &&
    prevData && // System needs to exist in cache
    new Date(prevData.date) < lastPPTick && // Data needs to be from previous cycle
    ((ppData.lastCycleStart && prevData.powerState !== undefined && prevData.powerState !== "Unoccupied") ||
      ((prevData?.powerConflictProgress?.length ?? 0) > 0 && !ppData.lastCycleStart && !prevData.cycleStart))
  ) {
    // Delete system if no data for this cycle when it was in control before, or when it has not been having PP data for multiple cycles.
    deleteCache(`edbgs-map:pp-alert:${ppData.id64}`);
    return true;
  }
  return false;
}

/**
 * Returns true if a snipe has been detected and logged.
 */
export function checkForSnipe(
  prevData: SpanshDumpPPData | null,
  currData: SpanshDumpPPData,
  lastPPTick = getLastPPTickDate(),
): boolean {
  if (currData.powerState === "Unoccupied" && prevData?.controllingPower && prevData.cycleStart) {
    // Snipes from control to unoccupied.
    // Note that without deep analysis, we cannot know if an exploited system dropped due to nearby fort drop or was actually sniped itself.
    // Other types of snipes that leave the power in control are handled further down.
    const cp =
      (prevData.powerStateControlProgress ?? 0) < 0
        ? 0
        : getCPToTierDrop(
            prevData.powerStateReinforcement,
            prevData.powerStateUndermining,
            prevData.cycleStart.startProgress,
            prevData.cycleStart.startTier,
          );
    logSnipe(currData.name, "EOC Undermining", prevData.controllingPower, cp, prevData, currData);
    return true;
  } else if (currData.powerConflictProgress) {
    // Aquisition in-progress snipes
    let hadSnipe = false;
    const ageOfData = prevData?.date
      ? (new Date(currData.date).valueOf() - new Date(prevData.date).valueOf()) / 36000000
      : 1;
    const acqThreshold = 0.3 + 0.7 * Math.min(1, ageOfData); // 30% to 100% drops in 10h
    const fullPowers = currData.powerConflictProgress.reduce((full, x) => (x.progress >= 1 ? full + 1 : full), 0);
    for (const p of currData.powerConflictProgress) {
      const prevValue = prevData?.powerConflictProgress?.find((x) => x.power === p.power)?.progress;
      const diff = p.progress - (prevValue ?? 0);
      // Check for snipes if we know previous data, full acquisition if we don't. Ignore past 100% but only if no other power is at 100 too.
      if (
        (prevValue && (prevValue < 1 || fullPowers > 1) && p.progress >= 0.5 && diff >= acqThreshold) ||
        (!prevValue && p.progress >= 1)
      ) {
        logSnipe(currData.name, "Acquisition", p.power, Math.floor(diff * 120000), prevData, currData);
        hadSnipe = true;
      }
    }
    return hadSnipe;
  } else if (currData.controllingPower && currData.powerStateControlProgress !== undefined) {
    // Last data was still in acquisition and got sniped?
    const lastCycleAcqProgress = prevData?.powerConflictProgress?.find(
      (x) => x.power === currData.controllingPower,
    )?.progress;
    if (lastCycleAcqProgress && lastCycleAcqProgress < 0.8 && currData.powerStateControlProgress >= 0) {
      // Added progress >= 0 check to account for caching bug reporting lost system as exploited with negative progress for some.
      const threshold =
        prevData?.powerConflictProgress?.reduce((highest, x) => (x.progress > highest ? x.progress : highest), 1) ?? 1;
      logSnipe(
        currData.name,
        "EOC Acquisition",
        currData.controllingPower,
        Math.floor((threshold - lastCycleAcqProgress) * 120000),
        prevData,
        currData,
      );
      return true;
    }
    // UM Snipe, just check for 25k drops (beyond expected decay), better catch a bit too much than too little
    const um = currData?.powerStateUndermining ?? 0;
    const umDiff = um - (prevData?.powerStateUndermining ?? 0);
    const currPPCS = calculatePPControlSegments(currData);
    const {
      startProgress: currStartProgress,
      startTier: currStartTier,
      startBar: currStartBar,
    } = currData.cycleStart || currPPCS;
    if (umDiff > 25000 && um > getDecayValue(currStartProgress, currStartTier) + 25000) {
      logSnipe(currData.name, "Undermining", currData.controllingPower, umDiff, prevData, currData);
      return true;
    }
    // Reinforcement Snipe, much less likely to have interesting stuff. Use an expanding scale up to 10h diff
    const ageOfData = prevData?.date
      ? (new Date(currData.date).valueOf() - new Date(prevData.date).valueOf()) / 36000000
      : 1;
    const reinfThreshold = 50000 + 100000 * Math.min(1, ageOfData); // 50k to 150k in 10h
    const reinfDiff = (currData?.powerStateReinforcement ?? 0) - (prevData?.powerStateReinforcement ?? 0);
    if (
      reinfDiff > reinfThreshold &&
      (!prevData?.powerStateReinforcement ||
        prevData.powerState !== "Stronghold" ||
        (prevData.powerStateControlProgress ?? 0) < 1) // Ignore reinf sniping maxed Strongholds
    ) {
      logSnipe(currData.name, "Reinforcement", currData.controllingPower, reinfDiff, prevData, currData);
      return true;
    }
    // EOC progress control snipes that weren't caught so far.
    // From this point forward require prevData to exist
    if (!prevData) return false;
    const prevDataDate = new Date(prevData.date);
    // Log snipes for systems that should be dropped but have cache bug
    if (
      currData.powerState === "Exploited" &&
      currData.powerStateControlProgress < -0.5 && // Somewhat arbitrary buffer since cache bug systems should be in the lower half of the segment
      prevData.powerState === "Exploited" &&
      prevDataDate < lastPPTick
    ) {
      const cp = Math.max(0, segmentPercentToCP(prevData.powerStateControlProgress ?? 0, prevData.powerState));
      logSnipe(currData.name, "EOC Undermining", currData.controllingPower, cp, prevData, currData);
      return true;
    }
    // Check movements around what should be a cycle tick
    if (
      prevDataDate < lastPPTick ||
      (currData.lastCycleStart &&
        !equals(currStartBar, currData.lastCycleStart.startBar) &&
        !equals(currStartBar, prevData.lastCycleStart?.startBar) &&
        !equals(currStartBar, prevData.cycleStart?.startBar))
    ) {
      // Require prev cycle start data.
      if (!prevData.cycleStart) return false;
      const prevPPCS = calculatePPControlSegments(prevData);
      const currTotalStartCP = segmentPercentToTotalCP(currStartProgress, currStartTier);
      // Require progress to be different so that late cycle updates are not seen as snipes when the start marker doesn't match the expected progress marker.
      if (Math.abs(currPPCS.currentBar - prevPPCS.currentBar) < 0.0125) return false; // 5% progress difference
      // Ignore snipes above 25% that did less than 20% in the same tier
      if (
        prevData.cycleStart.startTier === currStartTier &&
        currStartProgress > 0.25 &&
        Math.abs(currStartProgress - prevPPCS.currentProgress) < 0.2
      )
        return false;
      // Ignore maxed Strongholds resetting
      if (currStartTier === "Stronghold" && currStartProgress > 0.999) {
        return false;
      }
      // Get marker difference between last marker and current cycle start marker.
      const diffMarkerCP = currTotalStartCP - prevPPCS.totalCP;
      // Require marker to have moved at least 25k UM or reinf threshold reinforcements
      if (diffMarkerCP > -25000 && diffMarkerCP < reinfThreshold) return false;
      // Calculate prev cycle CP without caps, to include overcapped CP that can be snipe countered.
      const prevCP =
        segmentPercentToTotalCP(prevData.cycleStart.startProgress, prevData.cycleStart.startTier) +
        (prevData.powerStateReinforcement ?? 0) -
        (prevData.powerStateUndermining ?? 0);
      const cp = currTotalStartCP - prevCP;
      if (cp > 0) {
        logSnipe(currData.name, "EOC Reinforcement", currData.controllingPower, cp, prevData, currData);
        return true;
      } else {
        logSnipe(currData.name, "EOC Undermining", currData.controllingPower, -cp, prevData, currData);
        return true;
      }
    }
  }
  return false;
}
