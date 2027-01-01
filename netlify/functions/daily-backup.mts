import { getStore } from "@netlify/blobs";
import type { Config, Context } from "@netlify/functions";
import { BACKUP_STORE_NAME, createBackup, type BackupStore } from "../lib/backups.mts";
import type { CasCapableStore } from "../lib/cas.mts";
import { resolveStoreEnvironment, scopedStoreName } from "../lib/environment.mts";

// Daily automatic backup (00:00 UTC). Netlify runs scheduled functions only for the
// published production deploy. A failure is thrown, so it shows as failed in the logs.
export default async (_req: Request, context?: Context): Promise<Response> => {
  const env = resolveStoreEnvironment(context);
  const open = (name: string) => getStore({ name: scopedStoreName(name, env), consistency: "strong" });
  const res = await createBackup(open("top-laptop-store") as unknown as CasCapableStore, open(BACKUP_STORE_NAME) as unknown as BackupStore, {
    kind: "auto",
    createdBy: "Sauvegarde automatique",
    environment: env,
    now: Date.now(),
  });
  if (!res.ok) throw new Error(`Daily backup (${env}) failed: ${res.code}`);
  console.log(`Daily backup (${env}): ${res.manifest.id}, ${res.manifest.bytes} bytes, encrypted: ${res.manifest.encrypted}`);
  return new Response(JSON.stringify({ ok: true, id: res.manifest.id }), { headers: { "Content-Type": "application/json" } });
};

export const config: Config = {
  schedule: "@daily",
};
