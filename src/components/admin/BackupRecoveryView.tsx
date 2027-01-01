import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from '../../context/StoreContext';
import type { BackupEncryption, RestoreMode, RestoreResult, ServerBackup } from '../../types';
import { AlertTriangle, CheckCircle2, Database, Download, RefreshCw, ShieldCheck, Upload } from 'lucide-react';

const KIND_LABEL: Record<ServerBackup['kind'], string> = {
  auto: 'Automatique (quotidienne)',
  manual: 'Manuelle',
  'pre-restore': 'Avant restauration',
};
const KEY_LABEL: Record<string, string> = {
  products: 'Produits',
  orders: 'Commandes',
  customers: 'Clients',
  commercialDocuments: 'Documents',
  deliveryCompanies: 'Transporteurs',
  wilayas: 'Wilayas',
  categories: 'Catégories',
  employees: 'Employés',
  settings: 'Paramètres boutique',
  themeSettings: 'Thème',
  documentSettings: 'Paramètres documents',
  inventoryMovements: 'Mouvements de stock',
  activityLogs: 'Journal',
  ordersRecycleBin: 'Corbeille',
};
const label = (key: string) => KEY_LABEL[key] || key;

interface Source {
  name: string;
  id?: string;
  file?: unknown;
}

export const BackupRecoveryView: React.FC = () => {
  const { listBackups, createBackup, verifyBackup, downloadBackup, restoreBackup, currentEmployee } = useStore();
  const isSuperAdmin = currentEmployee?.role === 'SUPER_ADMIN';

  const [backups, setBackups] = useState<ServerBackup[] | null>(null);
  const [encryption, setEncryption] = useState<BackupEncryption>('off');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [mode, setMode] = useState<RestoreMode>('missing');
  const [preview, setPreview] = useState<RestoreResult | null>(null);

  const refresh = async () => {
    const res = await listBackups();
    if (!res.ok) {
      setBackups([]);
      setMessage({ ok: false, text: res.error || 'Liste des sauvegardes indisponible.' });
      return;
    }
    setBackups(res.backups || []);
    setEncryption(res.encryption || 'off');
  };
  useEffect(() => {
    void refresh();
    // Loaded once when the page opens, then after each action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = () =>
    run(async () => {
      const res = await createBackup();
      setMessage(
        res.ok
          ? { ok: true, text: 'Sauvegarde enregistrée sur le serveur et relue sans erreur.' }
          : { ok: false, text: res.error || 'La sauvegarde a échoué.' }
      );
      if (res.ok) await refresh();
    });

  const handleVerify = (b: ServerBackup) =>
    run(async () => {
      const res = await verifyBackup(b.id);
      setMessage(
        res.ok && res.verified
          ? { ok: true, text: `Sauvegarde du ${new Date(b.createdAt).toLocaleString('fr-DZ')} : contenu intact.` }
          : { ok: false, text: res.error || 'Cette sauvegarde est endommagée.' }
      );
    });

  const handleDownload = (b: ServerBackup) =>
    run(async () => {
      const res = await downloadBackup(b.id);
      if (!res.ok) {
        setMessage({ ok: false, text: res.error || 'Téléchargement refusé.' });
        return;
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(res.file)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `TOP_LAPTOP_SAUVEGARDE_${b.createdAt.slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage({ ok: true, text: 'Fichier téléchargé. Il n’est pas chiffré et contient les données clients : gardez-le en lieu sûr.' });
    });

  const choose = (next: Source | null) => {
    setSource(next);
    setPreview(null);
    setMessage(null);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      choose({ name: file.name, file: JSON.parse(await file.text()) });
    } catch {
      setMessage({ ok: false, text: 'Fichier de sauvegarde illisible.' });
    }
  };

  const handleRestore = useCallback(
    (dryRun: boolean) =>
      run(async () => {
        if (!source) return;
        const res = await restoreBackup({ id: source.id, file: source.file, mode, dryRun });
        if (!res.ok) {
          setMessage({
            ok: false,
            text: `${res.error || 'La restauration a échoué.'}${res.code === 'RESTORE_INCOMPLETE' ? ' Une partie des données a été restaurée : relancez la restauration.' : ''}`,
          });
          return;
        }
        if (dryRun) {
          setPreview(res.result || null);
          return;
        }
        setSource(null);
        setPreview(null);
        setMessage({ ok: true, text: 'Restauration confirmée par le serveur. Une copie de l’état précédent a été gardée.' });
        await refresh();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, mode]
  );

  const changes = preview ? Object.entries(preview.report).filter(([, r]) => r.added + r.overwritten > 0) : [];
  const smallBtn = 'px-3 py-1.5 rounded-lg bg-blue-950 hover:bg-blue-900 text-cyan-300 hover:text-white font-bold text-xs disabled:opacity-50';

  return (
    <div className="space-y-6">
      <div className="bg-[#080F1C] p-6 rounded-2xl border border-blue-900/40 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Database className="w-5 h-5 text-cyan-400" />
              <span>Sauvegarde & restauration</span>
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Une sauvegarde complète est faite chaque jour sur le serveur. Chaque copie est relue et contrôlée avant d’être enregistrée.
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {encryption === 'on'
                ? 'Les nouvelles sauvegardes sont chiffrées (AES-256).'
                : encryption === 'invalid'
                ? 'Clé de chiffrement invalide : corrigez BACKUP_ENCRYPTION_KEY dans Netlify.'
                : 'Les sauvegardes ne sont pas chiffrées ; seul le serveur de la boutique peut les lire.'}
            </p>
          </div>
          <button
            onClick={handleCreate}
            disabled={busy}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Database className="w-4 h-4" />
            <span>Sauvegarder maintenant</span>
          </button>
        </div>

        {message && (
          <div
            role={message.ok ? 'status' : 'alert'}
            className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
              message.ok ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300' : 'bg-rose-950/80 border-rose-500/60 text-rose-300'
            }`}
          >
            {message.ok ? <CheckCircle2 className="w-4 h-4 flex-shrink-0" /> : <AlertTriangle className="w-4 h-4 flex-shrink-0" />}
            <span>{message.text}</span>
          </div>
        )}
      </div>

      {source && (
        <div className="bg-[#080F1C] p-6 rounded-2xl border border-amber-600/50 space-y-4 text-xs text-slate-300">
          <h4 className="text-sm font-bold text-white">Restaurer : {source.name}</h4>
          <div className="space-y-2">
            <label className="flex items-start gap-2">
              <input type="radio" name="restore-mode" checked={mode === 'missing'} onChange={() => { setMode('missing'); setPreview(null); }} />
              <span>
                <strong className="text-white">Remettre seulement ce qui manque</strong> (conseillé). Rien d’actuel n’est modifié.
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="restore-mode" checked={mode === 'overwrite'} onChange={() => { setMode('overwrite'); setPreview(null); }} />
              <span>
                <strong className="text-white">Revenir aussi aux anciennes fiches</strong> : produits, clients, transporteurs et paramètres reprennent leur
                ancienne version. Le stock, les commandes et les documents actuels ne sont jamais remplacés.
              </span>
            </label>
          </div>

          {preview && (
            <div className="p-3 rounded-xl bg-[#050A14] border border-blue-900/40 space-y-1">
              {changes.length === 0 ? (
                <p>Rien à restaurer : toutes ces données sont déjà présentes.</p>
              ) : (
                changes.map(([key, r]) => (
                  <p key={key}>
                    {label(key)} : {r.added} à remettre{r.overwritten > 0 ? `, ${r.overwritten} à remplacer` : ''}
                  </p>
                ))
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {!preview && (
              <button onClick={() => handleRestore(true)} disabled={busy} className={smallBtn}>
                Voir ce qui changera
              </button>
            )}
            {preview && changes.length > 0 && (
              <button
                onClick={() => handleRestore(false)}
                disabled={busy}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Confirmer la restauration</span>
              </button>
            )}
            <button onClick={() => choose(null)} disabled={busy} className={smallBtn}>
              Annuler
            </button>
          </div>
        </div>
      )}

      <div className="bg-[#080F1C] rounded-2xl border border-blue-900/40 overflow-hidden">
        <div className="p-4 bg-[#050A14] border-b border-blue-900/40">
          <h4 className="text-xs font-bold text-white">Sauvegardes sur le serveur ({backups?.length ?? '…'})</h4>
        </div>
        <div className="divide-y divide-blue-900/30 text-xs">
          {backups?.length === 0 && <div className="p-6 text-center text-slate-500">Aucune sauvegarde pour l’instant.</div>}
          {backups?.map((b) => (
            <div key={b.id} className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="font-bold text-white">{new Date(b.createdAt).toLocaleString('fr-DZ')}</div>
                <div className="text-[11px] text-slate-400">
                  {KIND_LABEL[b.kind]} • {b.encrypted ? 'chiffrée' : 'non chiffrée'}
                  {b.consistent ? '' : ' • des données changeaient pendant la copie'}
                </div>
                <div className="text-[11px] text-slate-400">
                  {['products', 'orders', 'customers', 'commercialDocuments']
                    .filter((k) => b.keys[k])
                    .map((k) => `${b.keys[k].count} ${label(k).toLowerCase()}`)
                    .join(' • ')}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => handleVerify(b)} disabled={busy} className={`${smallBtn} flex items-center gap-1.5`}>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Vérifier</span>
                </button>
                {isSuperAdmin && (
                  <>
                    <button onClick={() => handleDownload(b)} disabled={busy} className={`${smallBtn} flex items-center gap-1.5`}>
                      <Download className="w-3.5 h-3.5" />
                      <span>Télécharger</span>
                    </button>
                    <button
                      onClick={() => choose({ name: new Date(b.createdAt).toLocaleString('fr-DZ'), id: b.id })}
                      disabled={busy}
                      className={smallBtn}
                    >
                      Restaurer
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {isSuperAdmin && (
        <div className="bg-[#080F1C] p-6 rounded-2xl border border-blue-900/40 space-y-3">
          <h4 className="text-sm font-bold text-white flex items-center gap-2">
            <Upload className="w-4 h-4 text-cyan-400" />
            <span>Restaurer depuis un fichier</span>
          </h4>
          <p className="text-xs text-slate-400">Fichier .json téléchargé depuis TOP LAPTOP. Les comptes employés ne sont jamais repris d’un fichier.</p>
          <input
            type="file"
            accept=".json,application/json"
            aria-label="Fichier de sauvegarde"
            onChange={handleFile}
            className="text-xs text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-blue-950 file:text-cyan-300"
          />
        </div>
      )}
    </div>
  );
};
