import type { PageServerLoadEvent } from "./$types";
import { dbGet } from "#lib/server/DB.js";
import { error } from "@sveltejs/kit";

export async function load({ params }: PageServerLoadEvent) {
  const q = await dbGet<{ short: string; long: string }>("SELECT * FROM shortlinks WHERE short = ?", params.shortlink);

  if (!q || !q.long) error(404, "Could not find data for this shortlink!");

  return {
    long: q.long,
  };
}
