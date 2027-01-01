// Who may use the backups: manage_backups can list, create and check them; only a
// Super Admin can download one or restore, because a backup holds everything.
import { appendActivityLog } from "./activityLog.mts";
import {
  createBackup, dataFromFile, downloadable, encryptionStatus, listBackups, openBackup, restoreBackup, RETENTION, type BackupStore,
} from "./backups.mts";
import type { CasCapableStore } from "./cas.mts";
import { refuse, type Rec, type Refusal } from "./records.mts";
import type { AuthenticatedPrincipal } from "./security.mts";

/** Netlify functions answer with at most 6 MB. */
const MAX_DOWNLOAD_BYTES = 5_500_000;

export async function handleBackupAction(
  store: CasCapableStore,
  openStore: () => BackupStore | null,
  p: AuthenticatedPrincipal,
  body: Rec,
  now: number,
  environment: string
): Promise<{ ok: true; data: Rec } | (Refusal & Rec) | null> {
  const action = String(body.action);
  if (!["backupList", "backupCreate", "backupVerify", "backupDownload", "backupRestore"].includes(action)) return null;
  const onlySuperAdmin = action === "backupDownload" || action === "backupRestore";
  if (!p.isSuperAdmin && (onlySuperAdmin || !p.permissions.has("manage_backups"))) {
    return refuse(403, onlySuperAdmin ? "Forbidden: only a Super Admin can download or restore a backup" : "Forbidden: manage_backups permission required") as Refusal & Rec;
  }
  const backups = openStore();
  if (!backups) return refuse(503, "The backup storage is not available.", "BACKUP_STORE_UNAVAILABLE") as Refusal & Rec;
  const by = p.sanitizedEmployee.name;
  const id = typeof body.id === "string" ? body.id : "";

  if (action === "backupList") {
    return { ok: true, data: { backups: await listBackups(backups), encryption: encryptionStatus(), retention: RETENTION } };
  }
  if (action === "backupCreate") {
    const res = await createBackup(store, backups, { kind: "manual", createdBy: by, environment, now });
    if (!res.ok) return res as Refusal & Rec;
    await appendActivityLog(store, now, { action: "BACKUP_CREATE", details: `Sauvegarde ${res.manifest.id}`, targetRecord: res.manifest.id, principal: p });
    return { ok: true, data: { backup: res.manifest } };
  }
  if (action === "backupVerify") {
    const res = await openBackup(backups, id);
    return res.ok ? { ok: true, data: { backup: res.manifest, verified: true } } : (res as Refusal & Rec);
  }
  if (action === "backupDownload") {
    const res = await openBackup(backups, id);
    if (!res.ok) return res as Refusal & Rec;
    const data = downloadable(res.data);
    if (Buffer.byteLength(JSON.stringify(data)) > MAX_DOWNLOAD_BYTES) {
      return refuse(413, "This backup is too large to download here. It remains available for a restore.", "BACKUP_TOO_LARGE") as Refusal & Rec;
    }
    await appendActivityLog(store, now, { action: "BACKUP_CREATE", details: `Téléchargement de la sauvegarde ${id}`, targetRecord: id, principal: p });
    return { ok: true, data: { file: { format: 1, id, createdAt: res.manifest.createdAt, encrypted: false, data } } };
  }

  // backupRestore
  const mode = body.mode === "overwrite" ? "overwrite" : "missing";
  const dryRun = body.dryRun === true;
  if (!dryRun && body.confirm !== "RESTORE") return refuse(400, "The restore was not confirmed.", "CONFIRMATION_REQUIRED") as Refusal & Rec;
  const source = body.file !== undefined ? dataFromFile(body.file) : await openBackup(backups, id);
  if (!source.ok) return source as Refusal & Rec;
  let safety: string | undefined;
  if (!dryRun) {
    const before = await createBackup(store, backups, { kind: "pre-restore", createdBy: by, environment, now });
    if (!before.ok && before.code !== "NOTHING_TO_BACK_UP") {
      return refuse(503, "The safety copy could not be made, so nothing was restored.", "SAFETY_BACKUP_FAILED") as Refusal & Rec;
    }
    safety = before.ok ? before.manifest.id : undefined;
  }
  const keys = Array.isArray(body.keys) ? body.keys.filter((k): k is string => typeof k === "string") : undefined;
  const res = await restoreBackup(store, { data: source.data, mode, keys, dryRun, now });
  if (!dryRun) {
    await appendActivityLog(store, now, {
      action: "BACKUP_RESTORE",
      details: `${res.ok ? "Restauration confirmée" : "Restauration incomplète"} (${mode}) depuis ${body.file !== undefined ? "un fichier" : id}`,
      targetRecord: id || undefined, principal: p,
    });
  }
  return res.ok ? { ok: true, data: { ...res, safetyBackupId: safety } } : ({ ...res, safetyBackupId: safety } as unknown as Refusal & Rec);
}
