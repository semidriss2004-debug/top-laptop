import { getStore } from "@netlify/blobs";
import type { Config, Context } from "@netlify/functions";
import { resolveStoreEnvironment, scopedStoreName } from "../lib/environment.mts";
import { purgeRecycleBin } from "../lib/recycleBin.mts";
import type { CasCapableStore } from "../lib/cas.mts";

// Daily purge of orders kept more than 20 days in the Recycle Bin. Idempotent:
// it only removes entries whose retention has expired. The same purge also runs
// whenever a Super Admin opens or changes the bin, so a missed run is harmless.
export default async (_req: Request, context?: Context): Promise<Response> => {
  const env = resolveStoreEnvironment(context);
  const store = getStore({ name: scopedStoreName("top-laptop-store", env), consistency: "strong" });
  const purged = await purgeRecycleBin(store as unknown as CasCapableStore, Date.now());
  console.log(`Recycle Bin purge (${env}): ${purged} expired order(s) permanently deleted`);
  return new Response(JSON.stringify({ ok: true, environment: env, purged }), {
    headers: { "Content-Type": "application/json" },
  });
};

export const config: Config = {
  schedule: "@daily",
};
