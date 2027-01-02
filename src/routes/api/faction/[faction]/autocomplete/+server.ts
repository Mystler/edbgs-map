import type { RequestEvent } from "./$types";
import { autoComplete } from "#lib/SpanshAPI.js";

export async function GET({ params }: RequestEvent): Promise<Response> {
  return Response.json(await autoComplete(params.faction, "autocomplete_controlling_minor_faction"));
}
