'use client';
import { useEffect, useState } from 'react';
import AdminShell from '../../../components/AdminShell';
import { api } from '../../../lib/api/client';

const money = (n: number) => `RWF ${Number(n || 0).toLocaleString('en-US')}`;
const TABS = [['REQUESTED', 'Waiting'], ['SENT', 'Sent'], ['PAID', 'Paid'], ['REJECTED', 'Declined'], ['FAILED', 'Failed'], ['', 'All']];
const tone: Record<string, string> = { REQUESTED: 'bg-amber-50 text-amber-700', PAYING: 'bg-sky-50 text-sky-700', SENT: 'bg-sky-50 text-sky-700', PAID: 'bg-emerald-50 text-emerald-700', REJECTED: 'bg-slate-100 text-slate-600', FAILED: 'bg-rose-50 text-rose-700' };

export default function TopUpRefundsPage() {
  const [tab, setTab] = useState('REQUESTED'); const [rows, setRows] = useState<any[]>([]);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState('');
  const load = async (t = tab) => { try { setRows(await api.get<any[]>(`/admin/topup-refunds${t ? `?status=${t}` : ''}`)); } catch (e: any) { setMsg(e?.message || 'Could not load.'); } };
  useEffect(() => { load(tab); }, [tab]);
  const act = async (id: string, fn: () => Promise<any>, ok: string) => { setBusy(id); setMsg(''); try { await fn(); setMsg(ok); await load(); } catch (e: any) { setMsg(e?.message || 'Failed.'); } finally { setBusy(''); } };

  return <AdminShell><div className="space-y-6">
    <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#00806A]">Finance</p><h2 className="mt-1 text-3xl font-bold">Top-up refunds</h2>
      <p className="mt-2 text-sm text-slate-500">Customers can ask for unspent wallet top-ups back. The money is held the moment they ask. Approving pays it to the number that topped up (minus the refund fee). Declining returns it to their wallet.</p></div>
    <div className="flex flex-wrap gap-2">{TABS.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${tab === k ? 'bg-[#008F77] text-white' : 'bg-white border text-slate-600'}`}>{l}</button>)}</div>
    {msg && <div className="rounded-xl border border-slate-200 bg-white p-3 text-sm">{msg}</div>}
    <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="overflow-x-auto"><table className="w-full min-w-[860px] text-left text-xs">
      <thead><tr className="border-b text-slate-500">{['Customer', 'Requested', 'Top-up', 'Fee', 'Pay out', 'Pay to', 'Status', 'Actions'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.id} className="border-b align-top">
        <td className="p-2"><p className="font-semibold">{[r.user?.firstName, r.user?.lastName].filter(Boolean).join(' ') || '—'}</p><p className="text-[10px] text-slate-500">{r.user?.phone || r.user?.email}</p>{r.reason && <p className="mt-1 text-[10px] italic text-slate-500">“{r.reason}”</p>}</td>
        <td className="p-2">{new Date(r.createdAt).toLocaleString()}</td>
        <td className="p-2">{money(r.amount)}</td><td className="p-2">{money(r.fee)}</td><td className="p-2 font-semibold">{money(r.payoutAmount)}</td><td className="p-2">{r.phone}</td>
        <td className="p-2"><span className={`rounded-full px-2 py-0.5 font-bold ${tone[r.status] || ''}`}>{r.status}</span>{r.lastError && <p className="mt-1 text-[10px] text-rose-600">{r.lastError}</p>}{r.reviewNote && <p className="mt-1 text-[10px] text-slate-500">{r.reviewNote}</p>}</td>
        <td className="p-2 space-x-3 whitespace-nowrap">{r.status === 'REQUESTED' && <>
          <button disabled={busy === r.id} className="font-semibold text-emerald-700 underline" onClick={() => { if (window.confirm(`Send ${money(r.payoutAmount)} to ${r.phone}?`)) act(r.id, () => api.post(`/admin/topup-refunds/${r.id}/approve`, {}), 'Refund sent to Eversend.'); }}>Approve & pay</button>
          <button disabled={busy === r.id} className="text-rose-700 underline" onClick={() => { const note = window.prompt('Why is this refund declined? The customer will see this.'); if (note) act(r.id, () => api.post(`/admin/topup-refunds/${r.id}/reject`, { note }), 'Declined. Money returned to the wallet.'); }}>Decline</button></>}</td>
      </tr>)}
      {!rows.length && <tr><td colSpan={8} className="p-6 text-center text-slate-400">Nothing here.</td></tr>}</tbody></table></div></section>
  </div></AdminShell>;
}
