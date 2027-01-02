import type { RequestEvent } from "./$types";
import { fetchColonizationTargets } from "#lib/SpanshAPI.js";

export async function GET({ params, setHeaders }: RequestEvent): Promise<Response> {
  setHeaders({ "cache-control": "max-age=3600" });

  return Response.json(
    await fetchColonizationTargets(parseFloat(params.X), parseFloat(params.Y), parseFloat(params.Z)),
  );
}
