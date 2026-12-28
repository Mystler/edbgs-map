<script lang="ts">
  import { browser } from "$app/env";
  import Chart from "#lib/components/Chart.svelte";
  import Tooltip from "#lib/components/Tooltip.svelte";
  import { Powers } from "#lib/Constants.js";
  import type { getCurrentCycleStats } from "#lib/server/PowerplayStats.js";
  import { slide } from "#lib/types/Animations.svelte.js";
  import Color from "colorjs.io";

  // For some reason typescript wants the definition here and doesn't see the one in app.d.ts
  type DeepPartial<T> = T extends object
    ? {
        [P in keyof T]?: DeepPartial<T[P]>;
      }
    : T;

  interface Props {
    stats: DeepPartial<Awaited<ReturnType<typeof getCurrentCycleStats>>>;
  }
  let { stats }: Props = $props();

  function f(number: number) {
    return number.toLocaleString("en-GB");
  }

  function excessColor(color: string) {
    return new Color(color).set({ alpha: 0.33 }).toString({ format: "hex" });
  }

  type ChartType =
    "Activity" | "Reinforcement" | "Undermining" | "Acquisition" | "Expected Acquisitions" | "Population";

  let displayChart = $derived<ChartType | undefined>(
    stats.allPowerStats?.reinfCP !== undefined &&
      stats.allPowerStats?.umCPNoDecay !== undefined &&
      stats.allPowerStats.cycleAcquisitionCP !== undefined
      ? "Activity"
      : undefined,
  );
  let noWaste = $state(false);

  if (browser) {
    (() => {
      const lsNoWaste = localStorage.getItem("ppStatsNoWaste");
      if (lsNoWaste) noWaste = JSON.parse(lsNoWaste);
    })();
    $effect(() => {
      localStorage.setItem("ppStatsNoWaste", JSON.stringify(noWaste));
    });
  }
</script>

{#if stats.allPowerStats?.reinfCPNoWaste !== undefined}
  <div>
    <label>
      <input type="checkbox" bind:checked={noWaste} />
      <Tooltip>
        {#snippet tooltip()}
          <div class="text-left text-xs">
            <p>
              Excess CP are an attempt at categorizing Control Points that are needlessly overdoing systems or grinding
              merits for personal gain with no actual relevance to Powerplay.
            </p>
            <p>
              For Reinforcement and Undermining, excess CP are considered:<br />
              - Any CP in systems that currently sit above 75% into Stronghold. These are assumed to be grinder systems.<br
              />
              - When a system is reinforced to the 25% cap of the next tier and Reinforcement past the cap is over 500k CP
              more than Undermining, then every Reinforcement CP above cap and all Undermining CP will be counted as excess.
            </p>
            <p>
              For Acquisitions, excess CP are considered:<br />
              - Every CP beyond 120k if this is the only available acquisition power in range.<br />
              - Every CP of leading power beyond 240k if and only if no other power has more than 30% progress.
            </p>
            <p>
              The filtering is only applied to the Activity, Reinforcement, Player UM, and In-Cycle-Acquisition stats.
              Charts will toggle the excess segment.
            </p>
          </div>
        {/snippet}
        <span class="underline decoration-dotted decoration-1">Exclude Excess CP from numbers and charts</span>
      </Tooltip>
    </label>
  </div>
{/if}

<!-- General stats -->
<div class="mt-4 flex flex-wrap justify-center gap-x-10 gap-y-2">
  {#if stats.allPowerStats?.systems && stats.allPowerStats?.updatedThisCycle}
    <div>
      <Tooltip>
        {#snippet tooltip()}The number of known Control Systems across all powers and the percentage of control systems
          that have been visited and updated at least once this cycle.{/snippet}
        <b class="underline decoration-dotted decoration-1">Control Systems:</b>
      </Tooltip>

      <br />
      {f(stats.allPowerStats.systems)} ({f(
        Math.round((stats.allPowerStats.updatedThisCycle / stats.allPowerStats.systems) * 100),
      )}%)
    </div>
  {/if}
  {#if stats.allPowerStats?.reinfCP !== undefined && stats.allPowerStats?.umCPNoDecay !== undefined && stats.allPowerStats?.cycleAcquisitionCP}
    <div>
      <Tooltip>
        {#snippet tooltip()}The total number of CP done by players in Reinforcement, Acquisition, and Undermining (with
          decay removed) across all known Powerplay systems with data from this cycle.{/snippet}
        <b class="underline decoration-dotted decoration-1">CP Activity:</b>
      </Tooltip><br />
      {#if noWaste && stats.allPowerStats.reinfCPNoWaste !== undefined && stats.allPowerStats.umCPNoDecayNoWaste !== undefined}
        {f(
          stats.allPowerStats.reinfCPNoWaste +
            stats.allPowerStats.umCPNoDecayNoWaste +
            (stats.allPowerStats.cycleAcquisitionCPNoWaste ?? stats.allPowerStats.cycleAcquisitionCP),
        )}
      {:else}
        {f(stats.allPowerStats.reinfCP + stats.allPowerStats.umCPNoDecay + stats.allPowerStats.cycleAcquisitionCP)}
      {/if}
    </div>
  {:else if stats.allPowerStats?.reinfCP !== undefined && stats.allPowerStats?.umCPNoDecay !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The total number of CP in both Reinforcement and Undermining (with decay removed) across all
          known Powerplay control systems with data from this cycle.<br /><br />This is an older version of the activity
          score from before in cycle Acquisition was being tracked.{/snippet}
        <b class="underline decoration-dotted decoration-1">CP Activity in Control Systems:</b>
      </Tooltip><br />
      {f(stats.allPowerStats.reinfCP + stats.allPowerStats.umCPNoDecay)}
    </div>
  {:else if stats.allPowerStats?.reinfCP !== undefined && stats.allPowerStats?.umCP !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The total number of CP in both Reinforcement and Undermining (including decay) across all
          known Powerplay control systems with data from this cycle..<br /><br />This is an older version of the
          activity score from before decay existed or in cycle Acquisition was being tracked.{/snippet}
        <b class="underline decoration-dotted decoration-1">CP Activity* in Control Systems:</b>
      </Tooltip><br />
      {f(stats.allPowerStats.reinfCP + stats.allPowerStats.umCP)}
    </div>
  {/if}
  {#if stats.allPowerStats?.reinfCP !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The total number of CP in Reinforcement across all known Powerplay control systems with data
          from this cycle.{/snippet}
        <b class="underline decoration-dotted decoration-1">CP of Reinforcements in Control Systems:</b>
      </Tooltip><br />
      {f(
        noWaste && stats.allPowerStats.reinfCPNoWaste
          ? stats.allPowerStats.reinfCPNoWaste
          : stats.allPowerStats.reinfCP,
      )}
    </div>
  {/if}
  {#if stats.allPowerStats?.umCP !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The total number of CP in Undermining (including decay) across all known Powerplay control
          systems with data from this cycle.{/snippet}
        <b class="underline decoration-dotted decoration-1">CP of Undermining in Control Systems:</b>
      </Tooltip><br />
      {f(stats.allPowerStats.umCP)}
    </div>
  {/if}
  {#if stats.allPowerStats?.umCPNoDecay !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The total number of CP in Undermining (with decay removed) across all known Powerplay
          control systems with data from this cycle.{/snippet}
        <b class="underline decoration-dotted decoration-1">CP of Player UM in Control Systems:</b>
      </Tooltip><br />
      {f(
        noWaste && stats.allPowerStats.umCPNoDecayNoWaste
          ? stats.allPowerStats.umCPNoDecayNoWaste
          : stats.allPowerStats.umCPNoDecay,
      )}
    </div>
  {/if}
  {#if stats.allPowerStats?.acquisitionCP !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The total number of CP accumulated in open Acquisition systems. By nature of Acquisitions,
          this includes work from past cycles if a system did not reach 100%.{/snippet}
        <b class="underline decoration-dotted decoration-1">CP of Acquisition Progress:</b>
      </Tooltip><br />
      {f(stats.allPowerStats.acquisitionCP)}
    </div>
  {/if}
  {#if stats.allPowerStats?.cycleAcquisitionCP !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The calculated number of CP that powers were known to do in Acquisitions this cycle.{/snippet}
        <b class="underline decoration-dotted decoration-1">CP of Acquisition in Cycle:</b>
      </Tooltip><br />
      {f(
        noWaste && stats.allPowerStats.cycleAcquisitionCPNoWaste
          ? stats.allPowerStats.cycleAcquisitionCPNoWaste
          : stats.allPowerStats.cycleAcquisitionCP,
      )}
    </div>
  {/if}
  {#if stats.allPowerStats?.expectedAcquisitions !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The total number of new systems expected to be controlled by a power next cycle.{/snippet}
        <b class="underline decoration-dotted decoration-1">Expected Acquisitions:</b>
      </Tooltip><br />
      {f(stats.allPowerStats.expectedAcquisitions)}
    </div>
  {/if}
  {#if stats.allPowerStats?.progressCP !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The converted number of all known control systems' current effective progress into CP. Per
          system value thus ranges from 0 for the left border of Exploited to 2 million for a maxed out Stronghold.{/snippet}
        <b class="underline decoration-dotted decoration-1">CP in System Progress Bars:</b>
      </Tooltip><br />
      {f(stats.allPowerStats.progressCP)}
    </div>
  {/if}
  {#if stats.allPowerStats?.population !== undefined}
    <div>
      <Tooltip>
        {#snippet tooltip()}The total amount of population controlled by all powers.{/snippet}
        <b class="underline decoration-dotted decoration-1">Controlled Population:</b>
      </Tooltip><br />
      {f(stats.allPowerStats.population)}
    </div>
  {/if}
</div>

<!-- Chart nav -->
{#snippet chartButton(type: ChartType)}
  <button
    class="link-btn"
    onclick={() => {
      displayChart = displayChart !== type ? type : undefined;
    }}
  >
    {type}
  </button>
{/snippet}
<div class="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2">
  {#if stats.allPowerStats?.reinfCP !== undefined && stats.allPowerStats?.umCPNoDecay !== undefined && stats.allPowerStats.cycleAcquisitionCP !== undefined}
    {@render chartButton("Activity")}
  {/if}
  {#if stats.allPowerStats?.reinfCP !== undefined}
    {@render chartButton("Reinforcement")}
  {/if}
  {#if stats.allPowerStats?.umCPNoDecay !== undefined}
    {@render chartButton("Undermining")}
  {/if}
  {#if stats.allPowerStats?.cycleAcquisitionCP !== undefined}
    {@render chartButton("Acquisition")}
  {/if}
  {#if stats.allPowerStats?.expectedAcquisitions !== undefined}
    {@render chartButton("Expected Acquisitions")}
  {/if}
  {#if Object.values(stats.powerStats ?? []).some((x) => x?.population !== undefined)}
    {@render chartButton("Population")}
  {/if}
</div>

<!-- Chart render -->
{#if displayChart}
  {#key displayChart}
    <div class="mt-4" transition:slide>
      <h3>{displayChart} in Cycle 2.{stats.cycle}</h3>
      <div class="relative m-auto mt-4 h-120 max-w-(--breakpoint-lg)">
        {#if displayChart === "Activity"}
          {const chartData = $derived(
            (
              [
                // Last column is for sort hacking to make excess appear after main
                [
                  "Reinforcement",
                  "#00a5ff",
                  stats.allPowerStats?.reinfCPNoWaste
                    ? stats.allPowerStats.reinfCPNoWaste
                    : (stats.allPowerStats?.reinfCP ?? 0),
                  stats.allPowerStats?.reinfCPNoWaste
                    ? stats.allPowerStats.reinfCPNoWaste
                    : (stats.allPowerStats?.reinfCP ?? 0),
                ],
                [
                  "Excess Reinforcement",
                  "#7fd2ff",
                  !noWaste && stats.allPowerStats?.reinfCPNoWaste && stats.allPowerStats.reinfCP
                    ? stats.allPowerStats.reinfCP - stats.allPowerStats.reinfCPNoWaste
                    : 0,
                  stats.allPowerStats?.reinfCPNoWaste
                    ? stats.allPowerStats.reinfCPNoWaste - 1
                    : (stats.allPowerStats?.reinfCP ?? 0),
                ],
                [
                  "Undermining",
                  "#ff3632",
                  stats.allPowerStats?.umCPNoDecayNoWaste
                    ? stats.allPowerStats.umCPNoDecayNoWaste
                    : (stats.allPowerStats?.umCPNoDecay ?? 0),
                  stats.allPowerStats?.umCPNoDecayNoWaste
                    ? stats.allPowerStats.umCPNoDecayNoWaste
                    : (stats.allPowerStats?.umCPNoDecay ?? 0),
                ],
                [
                  "Excess Undermining",
                  "#ff817f",
                  !noWaste && stats.allPowerStats?.umCPNoDecayNoWaste && stats.allPowerStats.umCPNoDecay
                    ? stats.allPowerStats.umCPNoDecay - stats.allPowerStats.umCPNoDecayNoWaste
                    : 0,
                  stats.allPowerStats?.umCPNoDecayNoWaste
                    ? stats.allPowerStats.umCPNoDecayNoWaste - 1
                    : (stats.allPowerStats?.umCPNoDecay ?? 0),
                ],
                [
                  "Acquisition",
                  "#aaaaaa",
                  stats.allPowerStats?.cycleAcquisitionCPNoWaste
                    ? stats.allPowerStats.cycleAcquisitionCPNoWaste
                    : (stats.allPowerStats?.cycleAcquisitionCP ?? 0),
                  stats.allPowerStats?.cycleAcquisitionCPNoWaste
                    ? stats.allPowerStats.cycleAcquisitionCPNoWaste
                    : (stats.allPowerStats?.cycleAcquisitionCP ?? 0),
                ],
                [
                  "Excess Acquisition",
                  "#dddddd",
                  !noWaste && stats.allPowerStats?.cycleAcquisitionCPNoWaste && stats.allPowerStats.cycleAcquisitionCP
                    ? stats.allPowerStats.cycleAcquisitionCP - stats.allPowerStats.cycleAcquisitionCPNoWaste
                    : 0,
                  stats.allPowerStats?.cycleAcquisitionCPNoWaste
                    ? stats.allPowerStats.cycleAcquisitionCPNoWaste - 1
                    : (stats.allPowerStats?.cycleAcquisitionCP ?? 0),
                ],
              ] as const
            )
              .filter((x) => x[2] > 0)
              .toSorted((a, b) => b[3] - a[3]),
          )}

          {const activityLabelThreshold = $derived(0.05 * chartData.reduce((sum, x) => sum + x[2], 0))}
          <Chart
            type="pie"
            legend={true}
            data={{
              labels: chartData.map((x) => x[0]),
              datasets: [
                {
                  data: chartData.map((x) => x[2]),
                  backgroundColor: chartData.map((x) => x[1]),
                  datalabels: {
                    display: (context) => {
                      const next = context.dataIndex >= chartData.length - 1 ? 0 : context.dataIndex + 1;
                      const prev = context.dataIndex <= 0 ? chartData.length - 1 : context.dataIndex - 1;

                      return (
                        !chartData[context.dataIndex][0].includes("Excess") ||
                        chartData[context.dataIndex][2] > activityLabelThreshold ||
                        (chartData[next][2] > activityLabelThreshold && chartData[prev][2] > activityLabelThreshold)
                      );
                    },
                  },
                },
              ],
            }}
          />
        {:else if displayChart === "Reinforcement"}
          {const chartData = $derived(
            Object.entries(stats.powerStats ?? [])
              .map(
                (x) =>
                  [
                    x[0],
                    Powers[x[0]].color,
                    x[1]?.reinfCPNoWaste ? x[1].reinfCPNoWaste : (x[1]?.reinfCP ?? 0),
                    !noWaste && x[1]?.reinfCPNoWaste ? (x[1]?.reinfCP ?? 0) - (x[1]?.reinfCPNoWaste ?? 0) : 0,
                  ] as const,
              )
              .toSorted((a, b) => b[2] + b[3] - a[2] - a[3]),
          )}
          <Chart
            type="bar"
            stack={true}
            data={{
              labels: chartData.map((x) => x[0]),
              datasets: [
                {
                  label: "Reinforcement",
                  data: chartData.map((x) => x[2]),
                  backgroundColor: chartData.map((x) => x[1]),
                },
                {
                  label: "Excess Reinforcement",
                  data: chartData.map((x) => x[3]),
                  backgroundColor: chartData.map((x) => excessColor(x[1])),
                  datalabels: {
                    display: "auto",
                  },
                },
              ],
            }}
          />
        {:else if displayChart === "Undermining"}
          {const chartData = $derived(
            Object.entries(stats.powerStats ?? [])
              .map(
                (x) =>
                  [
                    x[0],
                    Powers[x[0]].color,
                    x[1]?.umCPNoDecayNoWaste ? x[1].umCPNoDecayNoWaste : (x[1]?.umCPNoDecay ?? 0),
                    !noWaste && x[1]?.umCPNoDecayNoWaste
                      ? (x[1]?.umCPNoDecay ?? 0) - (x[1]?.umCPNoDecayNoWaste ?? 0)
                      : 0,
                  ] as const,
              )
              .toSorted((a, b) => b[2] + b[3] - a[2] - a[3]),
          )}
          <Chart
            type="bar"
            stack={true}
            data={{
              labels: chartData.map((x) => x[0]),
              datasets: [
                {
                  label: "Player Undermining",
                  data: chartData.map((x) => x[2]),
                  backgroundColor: chartData.map((x) => x[1]),
                },
                {
                  label: "Excess Player Undermining",
                  data: chartData.map((x) => x[3]),
                  backgroundColor: chartData.map((x) => excessColor(x[1])),
                  datalabels: {
                    display: "auto",
                  },
                },
              ],
            }}
          />
        {:else if displayChart === "Acquisition"}
          {const chartData = $derived(
            Object.entries(stats.powerStats ?? [])
              .map(
                (x) =>
                  [
                    x[0],
                    Powers[x[0]].color,
                    x[1]?.cycleAcquisitionCPNoWaste ? x[1].cycleAcquisitionCPNoWaste : (x[1]?.cycleAcquisitionCP ?? 0),

                    !noWaste && x[1]?.cycleAcquisitionCPNoWaste
                      ? (x[1]?.cycleAcquisitionCP ?? 0) - (x[1]?.cycleAcquisitionCPNoWaste ?? 0)
                      : 0,
                  ] as const,
              )
              .toSorted((a, b) => b[2] + b[3] - a[2] - a[3]),
          )}
          <Chart
            type="bar"
            stack={true}
            data={{
              labels: chartData.map((x) => x[0]),
              datasets: [
                {
                  label: "Acquisition in Cycle",
                  data: chartData.map((x) => x[2]),
                  backgroundColor: chartData.map((x) => x[1]),
                },
                {
                  label: "Excess Acquisition in Cycle",
                  data: chartData.map((x) => x[3]),
                  backgroundColor: chartData.map((x) => excessColor(x[1])),
                  datalabels: {
                    display: "auto",
                  },
                },
              ],
            }}
          />
        {:else if displayChart === "Expected Acquisitions"}
          {const chartData = $derived(
            Object.entries(stats.powerStats ?? [])
              .map((x) => [x[0], Powers[x[0]].color, x[1]?.expectedAcquisitions ?? 0] as const)
              .toSorted((a, b) => b[2] - a[2]),
          )}
          <Chart
            type="bar"
            data={{
              labels: chartData.map((x) => x[0]),
              datasets: [
                {
                  data: chartData.map((x) => x[2]),
                  backgroundColor: chartData.map((x) => x[1]),
                },
              ],
            }}
          />
        {:else if displayChart === "Population"}
          {const chartData = $derived(
            Object.entries(stats.powerStats ?? [])
              .map((x) => [x[0], Powers[x[0]].color, x[1]?.population ?? 0] as const)
              .toSorted((a, b) => b[2] - a[2]),
          )}
          <Chart
            type="bar"
            data={{
              labels: chartData.map((x) => x[0]),
              datasets: [
                {
                  data: chartData.map((x) => x[2]),
                  backgroundColor: chartData.map((x) => x[1]),
                },
              ],
            }}
          />
        {/if}
      </div>
    </div>
  {/key}
{/if}

<!-- Power Stat Cards -->
{#if stats.powerStats}
  <div class="mt-4 grid grid-cols-[repeat(auto-fit,minmax(225px,1fr))] gap-2">
    {#each Object.entries(stats.powerStats) as [power, ps] (power)}
      <div class="rounded-xl border-2 bg-zinc-800 p-1.5" style:border-color={Powers[power].color}>
        <h4 style:color={Powers[power].color}>{power}</h4>
        <div class="flex flex-col">
          {#if ps?.systems}
            <div class="flex justify-between gap-1">
              <b>Systems:</b>
              <span>{f(ps.systems)}</span>
            </div>
          {/if}
          {#if ps?.systems && ps?.fortified && ps?.stronghold}
            <div class="flex justify-between gap-1">
              <b>Exploited:</b>
              <span>{f(ps.systems - ps.fortified - ps.stronghold)}</span>
            </div>
          {/if}
          {#if ps?.fortified}
            <div class="flex justify-between gap-1">
              <b>Fortified:</b>
              <span>{f(ps.fortified)}</span>
            </div>
          {/if}
          {#if ps?.stronghold}
            <div class="mb-2 flex justify-between gap-1">
              <b>Strongholds:</b>
              <span>{f(ps.stronghold)}</span>
            </div>
          {/if}
          {#if ps?.reinfCP !== undefined && ps?.umCPNoDecay !== undefined && ps?.cycleAcquisitionCP !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The total number of CP by players in Reinforcement, Acquisition, and Undermining
                  (with decay removed) of this power's space this cycle.{/snippet}
                <b class="underline decoration-dotted decoration-1">Activity:</b>
              </Tooltip>
              <span>
                {#if noWaste && ps.reinfCPNoWaste !== undefined && ps.umCPNoDecayNoWaste !== undefined}
                  {f(
                    ps.reinfCPNoWaste + ps.umCPNoDecayNoWaste + (ps.cycleAcquisitionCPNoWaste ?? ps.cycleAcquisitionCP),
                  )}
                {:else}
                  {f(ps.reinfCP + ps.umCPNoDecay + ps.cycleAcquisitionCP)}
                {/if}
              </span>
            </div>
          {:else if ps?.reinfCP !== undefined && ps?.umCPNoDecay !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The total number of CP in both Reinforcement and Undermining (with decay removed) of
                  this power's space this cycle.<br />
                  This stat is from before in cyle Acquisition was tracked and thus does not include Acquisition CP.{/snippet}
                <b class="underline decoration-dotted decoration-1">Activity:</b>
              </Tooltip>
              <span>{f(ps.reinfCP + ps.umCPNoDecay)}</span>
            </div>
          {:else if ps?.reinfCP !== undefined && ps?.umCP !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The total number of CP in both Reinforcement and Undermining (including decay) of
                  this power's space this cycle.<br />
                  Does not include Acquisition CP since those can carry over between cycles. This is an old version of this
                  stat.{/snippet}
                <b class="underline decoration-dotted decoration-1">Activity*:</b>
              </Tooltip>
              <span>{f(ps.reinfCP + ps.umCP)}</span>
            </div>
          {/if}
          {#if ps?.reinfCP !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The total number of CP in Reinforcement of this power's space this cycle.{/snippet}
                <b class="underline decoration-dotted decoration-1">Reinforcement:</b>
              </Tooltip>
              <span>{f(noWaste && ps.reinfCPNoWaste ? ps.reinfCPNoWaste : ps.reinfCP)}</span>
            </div>
          {/if}
          {#if ps?.umCP !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The total number of CP in Undermining (including decay) of this power's space this
                  cycle.{/snippet}
                <b class="underline decoration-dotted decoration-1">Undermining:</b>
              </Tooltip>
              {f(ps.umCP)}
            </div>
          {/if}
          {#if ps?.umCPNoDecay !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The total number of CP in Undermining (with decay removed) of this power's space
                  this cycle.{/snippet}
                <b class="underline decoration-dotted decoration-1">Player UM:</b>
              </Tooltip>
              {f(noWaste && ps.umCPNoDecayNoWaste ? ps.umCPNoDecayNoWaste : ps.umCPNoDecay)}
            </div>
          {/if}
          {#if ps?.acquisitionCP !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The total number of CP accumulated by this power in open Acquisition systems. By
                  nature of Acquisitions, this includes work from past cycles if a system did not reach 100%.{/snippet}
                <b class="underline decoration-dotted decoration-1">Acquisition:</b>
              </Tooltip>
              <span>{f(ps.acquisitionCP)}</span>
            </div>
          {/if}
          {#if ps?.cycleAcquisitionCP !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The calculated number of CP that this power was known to spend in Acquisitions this
                  cycle.{/snippet}
                <b class="underline decoration-dotted decoration-1">Acq in Cycle:</b>
              </Tooltip>
              <span>
                {f(noWaste && ps.cycleAcquisitionCPNoWaste ? ps.cycleAcquisitionCPNoWaste : ps.cycleAcquisitionCP)}
              </span>
            </div>
          {/if}
          {#if ps?.expectedAcquisitions !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The current number of systems with the power leading the acquisition above 100%,
                  thus expecting it to control the system next cycle.{/snippet}
                <b class="underline decoration-dotted decoration-1">Expected New:</b>
              </Tooltip>
              <span>{f(ps.expectedAcquisitions)}</span>
            </div>
          {/if}
          {#if ps?.progressCP !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The converted number of all known control systems' current effective progress into
                  CP. Per system value thus ranges from 0 for the left border of Exploited to 2 million for a maxed out
                  Stronghold.{/snippet}
                <b class="underline decoration-dotted decoration-1">System CP:</b>
              </Tooltip>
              <span>{f(ps.progressCP)}</span>
            </div>
          {/if}
          {#if ps?.population !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The total amount of population controlled by this power.{/snippet}
                <b class="underline decoration-dotted decoration-1">Pops:</b>
              </Tooltip>
              <span>{f(ps.population)}</span>
            </div>
          {/if}
          {#if ps?.systems && ps?.updatedThisCycle !== undefined}
            <div class="flex justify-between gap-1">
              <Tooltip>
                {#snippet tooltip()}The percentage of control systems that have been visited and updated at least once
                  this cycle.{/snippet}
                <b class="underline decoration-dotted decoration-1">Updated:</b>
              </Tooltip>
              <span>{f(Math.round((ps.updatedThisCycle / ps.systems) * 100))}%</span>
            </div>
          {/if}
        </div>
      </div>
    {/each}
  </div>
{/if}
