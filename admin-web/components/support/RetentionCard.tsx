'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api/client';

const SEG: Record<string, string> = { PROSPECT: 'Never used Zana', NEW: 'New customer', ACTIVE: 'Active', LOYAL: 'Loyal', SLIPPING: 'Slipping away', LOST: 'Lost' };
const RISK: Record<string, string> = { HIGH: 'bg-red-100 text-red-700', MEDIUM: 'bg-amber-100 text-amber-700', NONE: 'bg-emerald-100 text-emerald-700' };
const field = 'w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs';

// Value and risk of this customer, plus a way to say sorry with money (limits depend on the support role).
export default function RetentionCard({ chatId, userId, role }: { chatId: string; userId: string; role?: string }) {
  const [d, setD] = useState<any>(null); const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(''); const [reason, setReason] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get<any>(`/admin/support/crm/customers/${userId}/card`).then(setD).catch(() => setD(null)), [userId]);
  useEffect(() => { setD(null); setOpen(false); setMsg(''); void load(); }, [load]);
  if (!d?.retention) return null;
  const r = d.retention, limit = d.goodwill.yourLimitRwf;
  const give = async () => { setBusy(true); setMsg(''); try { await api.post(`/admin/support/crm/${chatId}/goodwill`, { amountRwf: Number(amount), reason }); setMsg('Credit added to the customer’s wallet.'); setAmount(''); setReason(''); setOpen(false); await load(); } catch (e: any) { setMsg(e?.message && e.message.length < 200 ? e.message : 'Could not add the credit.'); } setBusy(false); };
  return <div className="mb-3 rounded-lg border border-slate-200 p-2 text-xs">
    <p className="mb-1 flex items-center justify-between font-bold text-slate-700">Customer value<span className={`rounded-full px-2 py-0.5 text-[10px] ${RISK[r.risk]}`}>{r.risk === 'NONE' ? 'Low risk' : r.risk === 'MEDIUM' ? 'Medium risk' : 'High risk of leaving'}</span></p>
    <p className="text-slate-600">{r.tier === 'GOLD' ? '🥇 Gold · ' : r.tier === 'SILVER' ? '🥈 Silver · ' : ''}{SEG[r.segment] ?? r.segment} · {r.orders} completed{r.recencyDays != null ? ` · last ${r.recencyDays} d ago` : ''}</p>
    {r.reasons?.length > 0 && <ul className="mt-1 list-disc pl-4 text-slate-500">{r.reasons.map((x: string) => <li key={x}>{x}</li>)}</ul>}
    {limit > 0 ? (open ? <div className="mt-2 space-y-1.5">
      <input type="number" min={1} max={limit} value={amount} onChange={e => setAmount(e.target.value)} placeholder={`Amount in RWF (up to ${limit.toLocaleString()})`} className={field} />
      <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="Why? (kept in the audit log)" className={field} />
      <div className="flex gap-2"><button disabled={busy || !amount || reason.trim().length < 10} onClick={give} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white disabled:opacity-40">Give credit</button><button onClick={() => setOpen(false)} className="font-semibold text-slate-500">Cancel</button></div></div>
      : <button onClick={() => setOpen(true)} className="mt-2 font-bold text-blue-600">Give a goodwill credit</button>)
      : <p className="mt-2 text-slate-400">Credits need a supervisor{role === 'AGENT' ? ' — use Escalate' : ''}.</p>}
    {d.goodwill.credits?.length > 0 && <p className="mt-1 text-slate-400">Past credits: {d.goodwill.credits.map((c: any) => `${c.amountRwf.toLocaleString()} RWF`).join(', ')}</p>}
    {msg && <p className="mt-1 text-slate-700">{msg}</p>}
  </div>;
}
