'use client';
import { useEffect, useState } from 'react';
import AdminShell from '../../../components/AdminShell';
import { api } from '../../../lib/api/client';

const money = (n: number) => `RWF ${Number(n || 0).toLocaleString('en-US')}`;
const FIELDS: { key: string; label: string; hint: string }[] = [
  { key: 'cashExposureLimit', label: 'Cash exposure limit (RWF)', hint: 'A driver who owes Zana this much cannot take cash jobs. 0 = no limit.' },
  { key: 'maxCashPerRide', label: 'Max cash per job (RWF)', hint: '0 = no limit.' },
  { key: 'maxOutstandingCashRides', label: 'Max unsettled cash jobs', hint: '0 = no limit.' },
  { key: 'withdrawalFeeTotal', label: 'Withdrawal fee charged (RWF)', hint: 'What a driver or merchant pays per wallet withdrawal.' },
  { key: 'withdrawalProviderCost', label: 'Withdrawal provider cost (RWF)', hint: 'Eversend payout cost. Fee minus this is Zana margin.' },
  { key: 'marketPayoutCostPerOrder', label: 'Market order payout cost (RWF)', hint: 'Folded into market product prices (two payouts per order).' },
  { key: 'topupRefundFee', label: 'Top-up refund fee: flat part (RWF)', hint: 'Kept when a customer refunds a top-up to mobile money.' },
  { key: 'topupRefundPercent', label: 'Top-up refund fee: percentage (%)', hint: 'Added to the flat part, as a % of the refunded top-up.' },
  { key: 'walletServiceChargePercent', label: 'Processing fee on wallet purchases (%)', hint: 'Added to the price of anything paid from the wallet, when switched on below.' },
  { key: 'pinMaxAttempts', label: 'Wrong PIN tries before lock', hint: '' },
  { key: 'pinLockMinutes', label: 'PIN lock minutes', hint: '' },
  { key: 'pinResetCooldownHours', label: 'Wait after PIN reset (hours)', hint: 'Withdrawals stay closed this long after a reset.' },
];

export default function CashControlsPage() {
  const [cfg, setCfg] = useState<any>(null); const [rows, setRows] = useState<any[]>([]);
  const [charges, setCharges] = useState<any>(null);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const load = async () => { try { const [c, e] = await Promise.all([api.get<any>('/admin/cash/config'), api.get<any[]>('/admin/cash/exposure')]); setCfg(c); setRows(e); api.get<any>('/admin/topup-refunds/service-charges/summary?days=30').then(setCharges).catch(() => {}); } catch (e: any) { setMsg(e?.message || 'Could not load.'); } };
  useEffect(() => { load(); }, []);
  const act = async (fn: () => Promise<any>, ok = 'Saved.') => { setBusy(true); setMsg(''); try { await fn(); setMsg(ok); await load(); } catch (e: any) { setMsg(e?.message || 'Failed.'); } finally { setBusy(false); } };

  return <AdminShell><div className="space-y-6">
    <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#00806A]">Security & finance</p><h2 className="mt-1 text-3xl font-bold">Cash & Withdrawal Controls</h2><p className="mt-2 text-sm text-slate-500">Limits are enforced on the server. Drivers reopen cash jobs automatically once what they owe is paid.</p></div>
    {msg && <div className="rounded-xl border border-slate-200 bg-white p-3 text-sm">{msg}</div>}
    {cfg && <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Settings</h3>
      <div className="mt-4 grid gap-3 md:grid-cols-3">{FIELDS.map(f => <label key={f.key} className="text-xs font-semibold text-slate-600">{f.label}<input type="number" value={cfg[f.key] ?? ''} onChange={e => setCfg({ ...cfg, [f.key]: Number(e.target.value) })} className="mt-1 block w-full rounded-lg border p-2 text-sm font-normal" />{f.hint && <span className="mt-1 block text-[10px] font-normal text-slate-400">{f.hint}</span>}</label>)}</div>
      <label className="mt-4 flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={!!cfg.walletServiceChargeEnabled} onChange={e => setCfg({ ...cfg, walletServiceChargeEnabled: e.target.checked })} /> Charge the wallet service charge on wallet purchases (rides, orders, deliveries)</label>
      <button disabled={busy} onClick={() => act(() => api.post('/admin/cash/config', { ...Object.fromEntries(FIELDS.map(f => [f.key, Number(cfg[f.key])])), walletServiceChargeEnabled: !!cfg.walletServiceChargeEnabled }))} className="mt-4 rounded-lg bg-[#008F77] px-4 py-2 text-xs font-bold text-white">Save settings</button></section>}
    {charges && <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Wallet service charges, last {charges.days} days</h3>
      <div className="mt-3 grid gap-3 md:grid-cols-3">{[['Collected', charges.collected.amount, charges.collected.count], ['Refunded', charges.refunded.amount, charges.refunded.count], ['Kept', charges.net, null]].map(([l, v, n]: any) => <div key={l} className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase text-slate-400">{l}</p><p className="mt-1 text-xl font-black">{money(v)}</p>{n != null && <p className="text-[10px] text-slate-400">{n} entries</p>}</div>)}</div>
      <p className="mt-2 text-[10px] text-slate-400">Compare "Kept" with the Eversend top-up fees you actually paid to check the recovery is on target.</p></section>}
    <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Drivers who owe Zana from cash jobs</h3>
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[800px] text-left text-xs"><thead><tr className="border-b text-slate-500">{['Driver', 'Owes', 'Limit', 'Open jobs', 'Cash jobs', 'Actions'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r.driverId} className="border-b"><td className="p-2"><p className="font-semibold">{r.name || '—'}</p><p className="text-[10px] text-slate-500">{r.phone}</p></td><td className="p-2 font-semibold">{money(r.outstanding)}</td><td className="p-2">{money(r.limit)}</td><td className="p-2">{r.openDebts}</td>
          <td className="p-2"><span className={`rounded-full px-2 py-0.5 font-bold ${r.restricted ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{r.restricted ? (r.manual ? 'Paused by admin' : 'Limit reached') : 'Open'}</span></td>
          <td className="p-2 space-x-3"><button className="underline" onClick={() => { const v = window.prompt('New cash limit for this driver in RWF (blank = use global limit):', ''); if (v === null) return; act(() => api.post('/admin/cash/driver-limit', { driverId: r.driverId, limit: v.trim() === '' ? null : Number(v) })); }}>Set limit</button>
            {r.manual ? <button className="text-emerald-700 underline" onClick={() => act(() => api.post('/admin/cash/restrict', { driverId: r.driverId, restricted: false }), 'Cash jobs reopened.')}>Reinstate</button> : <button className="text-rose-700 underline" onClick={() => { const reason = window.prompt('Reason for pausing cash jobs:'); if (reason) act(() => api.post('/admin/cash/restrict', { driverId: r.driverId, restricted: true, reason }), 'Cash jobs paused.'); }}>Pause cash</button>}</td></tr>)}
          {!rows.length && <tr><td colSpan={6} className="p-6 text-center text-slate-400">No driver owes Zana anything right now.</td></tr>}</tbody></table></div></section>
  </div></AdminShell>;
}
