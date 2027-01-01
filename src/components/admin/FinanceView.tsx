import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../context/StoreContext';
import { callStoreAction } from '../../services/storage';
import { Wallet, Megaphone, Users, Receipt, Trash2 } from 'lucide-react';

interface AdExpense { id: string; platform: string; amountDZD: number; date: string; note?: string; createdBy: string }
interface OtherExpense { id: string; label: string; amountDZD: number; date: string; note?: string; createdBy: string }
interface SalaryConfig { employeeId: string; employeeName: string; monthlySalaryDZD: number }
interface SalaryPayment { id: string; employeeId: string; employeeName: string; period: string; amountDZD: number; date: string; createdBy: string }
interface FinancialReport {
  from: string; to: string; ordersCount: number;
  revenueDZD: number; pendingReviewRevenueDZD: number; purchaseCostsDZD: number; grossProfitDZD: number;
  advertisingDZD: number; advertisingByPlatformDZD: Record<string, number>;
  salariesDZD: number; otherExpensesDZD: number; netProfitDZD: number; deliveryFeesDZD?: number;
}

const PLATFORMS = [
  { id: 'facebook', label: 'Facebook' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
];

const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => new Date().toISOString().slice(0, 7);
const monthBounds = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
};
const fmt = (n: number) => (Number(n) || 0).toLocaleString('fr-DZ') + ' DA';

const card = 'bg-[#080F1C] p-4 rounded-2xl border border-blue-900/40';
const input = 'w-full bg-[#050A14] text-white rounded-xl px-3 py-2 border border-blue-900/60 focus:border-cyan-400 focus:outline-none text-xs';
const button = 'px-3 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 text-white font-bold text-xs cursor-pointer disabled:opacity-50';

export const FinanceView: React.FC = () => {
  const { currentEmployee, employees, hasPermission } = useStore();
  const isSuperAdmin = currentEmployee?.role === 'SUPER_ADMIN';
  const isAccountant = currentEmployee?.role === 'ACCOUNTANT';
  const canRecordExpenses = isSuperAdmin || isAccountant || hasPermission('record_expenses');
  const canRecordSalaries = isSuperAdmin || isAccountant || hasPermission('record_salaries');

  const [month, setMonth] = useState(thisMonth());
  const [report, setReport] = useState<FinancialReport | null>(null);
  const [ads, setAds] = useState<AdExpense[]>([]);
  const [other, setOther] = useState<OtherExpense[]>([]);
  const [salaryConfig, setSalaryConfig] = useState<SalaryConfig[]>([]);
  const [payments, setPayments] = useState<SalaryPayment[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [adForm, setAdForm] = useState({ platform: 'facebook', amountDZD: '', date: today(), note: '' });
  const [otherForm, setOtherForm] = useState({ label: '', amountDZD: '', date: today(), note: '' });
  const [payForm, setPayForm] = useState({ employeeId: '', period: thisMonth(), amountDZD: '', date: today() });
  const [salaryEdits, setSalaryEdits] = useState<Record<string, string>>({});

  const apply = (data: any) => {
    if (Array.isArray(data?.ads)) setAds(data.ads);
    if (Array.isArray(data?.other)) setOther(data.other);
    if (Array.isArray(data?.salaryConfig)) setSalaryConfig(data.salaryConfig);
    if (Array.isArray(data?.salaryPayments)) setPayments(data.salaryPayments);
    if (data?.report) setReport(data.report);
  };

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    const { status, data } = await callStoreAction(body);
    setBusy(false);
    if (status !== 200 || !data?.ok) {
      setError(data?.error || 'Action refusée');
      return false;
    }
    setError('');
    apply(data);
    return true;
  };

  const load = () => run({ action: 'financeGet', ...monthBounds(month) });
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const refreshAfter = async (body: Record<string, unknown>): Promise<boolean> => {
    const ok = await run(body);
    if (ok) await load();
    return ok;
  };

  const monthly = useMemo(() => {
    const { from, to } = monthBounds(month);
    const inMonth = (d: string) => d >= from && d <= to;
    return {
      ads: ads.filter(a => inMonth(a.date)),
      other: other.filter(o => inMonth(o.date)),
      payments: payments.filter(p => inMonth(p.date)),
    };
  }, [ads, other, payments, month]);

  const salaryFor = (employeeId: string) => salaryConfig.find(c => c.employeeId === employeeId)?.monthlySalaryDZD;

  const reportRows: Array<[string, number, boolean?]> = report
    ? [
        ["Chiffre d'affaires (produits, hors livraison)", report.revenueDZD],
        ["Coûts d'achat", -report.purchaseCostsDZD],
        ['Bénéfice brut', report.grossProfitDZD, true],
        ['Publicité', -report.advertisingDZD],
        ['Salaires', -report.salariesDZD],
        ['Autres dépenses', -report.otherExpensesDZD],
        ['Bénéfice net', report.netProfitDZD, true],
      ]
    : [];

  return (
    <div className="space-y-4">
      <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <h2 className="text-sm font-black text-white flex items-center gap-2">
          <Wallet className="w-4 h-4 text-cyan-400" />
          <span>Finance & Rapports</span>
        </h2>
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <span>Mois</span>
          <input type="month" value={month} onChange={e => setMonth(e.target.value || thisMonth())} className={`${input} w-40`} />
        </label>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-300 text-xs">{error}</div>
      )}

      {/* Report */}
      <div className={card}>
        <h3 className="text-xs font-black text-white mb-3 flex items-center gap-2">
          <Receipt className="w-4 h-4 text-cyan-400" />
          <span>Rapport financier — {month}</span>
        </h3>
        {report ? (
          <div className="space-y-1.5 text-xs">
            {reportRows.map(([label, value, strong]) => (
              <div key={label} className={`flex justify-between ${strong ? 'font-black text-white border-t border-blue-900/40 pt-1.5' : 'text-slate-300'}`}>
                <span>{label}</span>
                <span className="font-mono">{fmt(value)}</span>
              </div>
            ))}
            <p className="text-[11px] text-slate-500 pt-2">
              {report.ordersCount} commande(s) non annulée(s) créées ce mois, dont {fmt(report.pendingReviewRevenueDZD)} encore en attente de validation.
              Publicité : Facebook {fmt(report.advertisingByPlatformDZD.facebook || 0)}, Instagram {fmt(report.advertisingByPlatformDZD.instagram || 0)}, TikTok {fmt(report.advertisingByPlatformDZD.tiktok || 0)}.
            </p>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Chargement…</p>
        )}
      </div>

      {/* Advertising */}
      <div className={card}>
        <h3 className="text-xs font-black text-white mb-3 flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-cyan-400" />
          <span>Dépenses publicitaires</span>
        </h3>
        {canRecordExpenses && (
          <form
            className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3"
            onSubmit={async e => {
              e.preventDefault();
              const ok = await refreshAfter({ action: 'financeRecordAdExpense', ...adForm, amountDZD: Number(adForm.amountDZD) });
              if (ok) setAdForm(f => ({ ...f, amountDZD: '', note: '' }));
            }}
          >
            <select value={adForm.platform} onChange={e => setAdForm({ ...adForm, platform: e.target.value })} className={input}>
              {PLATFORMS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <input type="number" min={1} required placeholder="Montant (DA)" value={adForm.amountDZD} onChange={e => setAdForm({ ...adForm, amountDZD: e.target.value })} className={input} />
            <input type="date" required value={adForm.date} onChange={e => setAdForm({ ...adForm, date: e.target.value })} className={input} />
            <input type="text" placeholder="Note (optionnel)" value={adForm.note} onChange={e => setAdForm({ ...adForm, note: e.target.value })} className={input} />
            <button type="submit" disabled={busy} className={button}>Enregistrer</button>
          </form>
        )}
        <ExpenseList
          rows={monthly.ads.map(a => ({ id: a.id, title: PLATFORMS.find(p => p.id === a.platform)?.label || a.platform, amount: a.amountDZD, date: a.date, by: a.createdBy, note: a.note }))}
          onDelete={canRecordExpenses ? id => refreshAfter({ action: 'financeDeleteExpense', kind: 'ad', id }) : undefined}
        />
      </div>

      {/* Other expenses */}
      <div className={card}>
        <h3 className="text-xs font-black text-white mb-3">Autres dépenses</h3>
        {canRecordExpenses && (
          <form
            className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3"
            onSubmit={async e => {
              e.preventDefault();
              const ok = await refreshAfter({ action: 'financeRecordOtherExpense', ...otherForm, amountDZD: Number(otherForm.amountDZD) });
              if (ok) setOtherForm(f => ({ ...f, label: '', amountDZD: '', note: '' }));
            }}
          >
            <input type="text" required placeholder="Description" value={otherForm.label} onChange={e => setOtherForm({ ...otherForm, label: e.target.value })} className={input} />
            <input type="number" min={1} required placeholder="Montant (DA)" value={otherForm.amountDZD} onChange={e => setOtherForm({ ...otherForm, amountDZD: e.target.value })} className={input} />
            <input type="date" required value={otherForm.date} onChange={e => setOtherForm({ ...otherForm, date: e.target.value })} className={input} />
            <input type="text" placeholder="Note (optionnel)" value={otherForm.note} onChange={e => setOtherForm({ ...otherForm, note: e.target.value })} className={input} />
            <button type="submit" disabled={busy} className={button}>Enregistrer</button>
          </form>
        )}
        <ExpenseList
          rows={monthly.other.map(o => ({ id: o.id, title: o.label, amount: o.amountDZD, date: o.date, by: o.createdBy, note: o.note }))}
          onDelete={canRecordExpenses ? id => refreshAfter({ action: 'financeDeleteExpense', kind: 'other', id }) : undefined}
        />
      </div>

      {/* Salaries */}
      <div className={card}>
        <h3 className="text-xs font-black text-white mb-3 flex items-center gap-2">
          <Users className="w-4 h-4 text-cyan-400" />
          <span>Salaires</span>
        </h3>
        <div className="space-y-1.5 mb-3">
          {employees.map(emp => (
            <div key={emp.id} className="flex flex-wrap items-center justify-between gap-2 text-xs p-2 rounded-lg bg-[#050A14] border border-blue-900/40">
              <span className="text-slate-200">{emp.name}</span>
              {isSuperAdmin ? (
                <span className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    placeholder="Salaire mensuel (DA)"
                    value={salaryEdits[emp.id] ?? (salaryFor(emp.id) ?? '')}
                    onChange={e => setSalaryEdits({ ...salaryEdits, [emp.id]: e.target.value })}
                    className={`${input} w-40`}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    className={button}
                    onClick={() => refreshAfter({ action: 'financeSetSalary', employeeId: emp.id, monthlySalaryDZD: Number(salaryEdits[emp.id] ?? salaryFor(emp.id) ?? 0) })}
                  >
                    Enregistrer
                  </button>
                </span>
              ) : (
                <span className="font-mono text-slate-300">{salaryFor(emp.id) !== undefined ? fmt(salaryFor(emp.id) as number) : 'Non configuré'}</span>
              )}
            </div>
          ))}
          {!isSuperAdmin && <p className="text-[11px] text-slate-500">La configuration des salaires est réservée au Super Admin.</p>}
        </div>

        {canRecordSalaries && (
          <form
            className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3"
            onSubmit={async e => {
              e.preventDefault();
              const ok = await refreshAfter({ action: 'financeRecordSalaryPayment', ...payForm, amountDZD: Number(payForm.amountDZD) });
              if (ok) setPayForm(f => ({ ...f, amountDZD: '' }));
            }}
          >
            <select
              required
              value={payForm.employeeId}
              onChange={e => {
                const configured = salaryFor(e.target.value);
                setPayForm({ ...payForm, employeeId: e.target.value, amountDZD: configured ? String(configured) : payForm.amountDZD });
              }}
              className={input}
            >
              <option value="">Employé…</option>
              {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
            </select>
            <input type="month" required value={payForm.period} onChange={e => setPayForm({ ...payForm, period: e.target.value })} className={input} title="Mois du salaire" />
            <input type="number" min={1} required placeholder="Montant (DA)" value={payForm.amountDZD} onChange={e => setPayForm({ ...payForm, amountDZD: e.target.value })} className={input} />
            <input type="date" required value={payForm.date} onChange={e => setPayForm({ ...payForm, date: e.target.value })} className={input} title="Date de paiement" />
            <button type="submit" disabled={busy} className={button}>Enregistrer le paiement</button>
          </form>
        )}
        <ExpenseList
          rows={monthly.payments.map(p => ({ id: p.id, title: `${p.employeeName} — salaire ${p.period}`, amount: p.amountDZD, date: p.date, by: p.createdBy }))}
          onDelete={canRecordSalaries ? id => refreshAfter({ action: 'financeDeleteSalaryPayment', id }) : undefined}
        />
      </div>
    </div>
  );
};

const ExpenseList: React.FC<{
  rows: Array<{ id: string; title: string; amount: number; date: string; by: string; note?: string }>;
  onDelete?: (id: string) => void;
}> = ({ rows, onDelete }) =>
  rows.length === 0 ? (
    <p className="text-xs text-slate-500">Aucune entrée ce mois.</p>
  ) : (
    <div className="space-y-1.5">
      {rows.map(r => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-xs p-2 rounded-lg bg-[#050A14] border border-blue-900/40">
          <div>
            <span className="text-slate-200 font-bold">{r.title}</span>
            <span className="text-slate-500"> · {r.date} · {r.by}{r.note ? ` · ${r.note}` : ''}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-white">{fmt(r.amount)}</span>
            {onDelete && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Supprimer cette entrée ?')) onDelete(r.id);
                }}
                className="p-1.5 rounded-lg bg-rose-950/40 text-rose-300 hover:text-white cursor-pointer"
                title="Supprimer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
