'use client';
import { useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';
import { PageHeader, StatusTabs, StatusBadge, EmptyState, TableCard } from '../../../components/ui';

const money = (n: number) => `RWF ${Number(n || 0).toLocaleString('en-US')}`;
export default function TopUpRefundsPage() {
  const [tab, setTab] = useState('REQUESTED'); const [all, setAll] = useState<any[]>([]);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState('');
  const load = async () => { try { setAll(await api.get<any[]>('/admin/topup-refunds')); } catch (e: any) { setMsg(e?.message || 'Could not load.'); } };
  useEffect(() => { load(); }, []);
  const rows = all.filter(r => !tab || (tab === 'SENT' ? ['SENT', 'PAYING'].includes(r.status) : r.status === tab));
  const n = (st: string[]) => all.filter(r => st.includes(r.status)).length;
  const act = async (id: string, fn: () => Promise<any>, ok: string) => { setBusy(id); setMsg(''); try { await fn(); setMsg(ok); await load(); } catch (e: any) { setMsg(e?.message || 'Failed.'); } finally { setBusy(''); } };

  return <>
    <PageHeader eyebrow="Finance" title="Top-up refunds" desc="Customers can ask for unspent wallet top-ups back. The money is held the moment they ask. Approving pays it to the number that topped up (minus the refund fee). Declining returns it to their wallet." />
    <StatusTabs value={tab} onChange={setTab} tabs={[
      { key: 'REQUESTED', label: 'Waiting for you', count: n(['REQUESTED']), tone: 'amber' },
      { key: 'SENT', label: 'Sent', count: n(['SENT', 'PAYING']) },
      { key: 'PAID', label: 'Paid', count: n(['PAID']), tone: 'green' },
      { key: 'REJECTED', label: 'Declined', count: n(['REJECTED']) },
      { key: 'FAILED', label: 'Failed', count: n(['FAILED']), tone: 'red' },
      { key: '', label: 'All', count: all.length },
    ]} />
    {msg && <div className="mb-4 rounded-xl border border-slate-200 bg-white p-3 text-sm">{msg}</div>}
    {rows.length === 0 ? <EmptyState title="Nothing here" hint={tab === 'REQUESTED' ? 'No refund requests are waiting.' : undefined} /> :
    <TableCard><table className="w-full min-w-[860px] text-left text-sm">
      <thead><tr>{['Customer', 'Requested', 'Top-up', 'Fee', 'Pay out', 'Pay to', 'Status', ''].map(h => <th key={h} className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map(r => <tr key={r.id} className="align-top">
        <td className="px-4"><p className="font-bold text-slate-900">{[r.user?.firstName, r.user?.lastName].filter(Boolean).join(' ') || '—'}</p><p className="text-xs text-slate-500">{r.user?.phone || r.user?.email}</p>{r.reason && <p className="mt-1 text-xs italic text-slate-500">“{r.reason}”</p>}</td>
        <td className="whitespace-nowrap px-4 text-xs text-slate-600">{new Date(r.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kigali' })}</td>
        <td className="whitespace-nowrap px-4">{money(r.amount)}</td><td className="whitespace-nowrap px-4">{money(r.fee)}</td><td className="whitespace-nowrap px-4 font-extrabold text-slate-900">{money(r.payoutAmount)}</td><td className="px-4">{r.phone}</td>
        <td className="px-4"><StatusBadge status={r.status === 'SENT' || r.status === 'PAYING' ? 'PENDING' : r.status} label={r.status === 'REQUESTED' ? 'Waiting' : r.status === 'REJECTED' ? 'Declined' : undefined} />{r.lastError && <p className="mt-1 text-xs text-rose-600">{r.lastError}</p>}{r.reviewNote && <p className="mt-1 text-xs text-slate-500">{r.reviewNote}</p>}</td>
        <td className="px-4"><div className="flex justify-end gap-1.5 whitespace-nowrap">{r.status === 'REQUESTED' && <>
          <button disabled={busy === r.id} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50" onClick={() => { if (window.confirm(`Send ${money(r.payoutAmount)} to ${r.phone}?`)) act(r.id, () => api.post(`/admin/topup-refunds/${r.id}/approve`, {}), 'Refund sent to Eversend.'); }}>Approve &amp; pay</button>
          <button disabled={busy === r.id} className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50" onClick={() => { const note = window.prompt('Why is this refund declined? The customer will see this.'); if (note) act(r.id, () => api.post(`/admin/topup-refunds/${r.id}/reject`, { note }), 'Declined. Money returned to the wallet.'); }}>Decline</button></>}</div></td>
      </tr>)}</tbody></table></TableCard>}
  </>;
}
