'use client';
import { useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';
import { PageHeader, StatusTabs, EmptyState, TableCard } from '../../../components/ui';

const money = (n: number) => `RWF ${Number(n || 0).toLocaleString('en-US')}`;
type Row = { id: string; at: string; amount: number; method: string; from: string; to: string; job: string; flagged: boolean; flagReason: string | null };

export default function TipsPage() {
  const [tab, setTab] = useState('all');
  const [days, setDays] = useState(30);
  const [data, setData] = useState<{ summary: { totalAmount: number; count: number; flagged: number }; tips: Row[] } | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    setMsg('');
    api.get<any>(`/admin/tips?days=${days}${tab === 'flagged' ? '&flagged=1' : ''}`).then(setData).catch((e: any) => setMsg(e?.message || 'Could not load.'));
  }, [tab, days]);
  const rows = data?.tips ?? [];

  return <>
    <PageHeader eyebrow="Finance" title="Tips" desc="Thank-you tips from customers to drivers. The driver receives 100%: no commission and no processing fee. Tips are passed through and are not Zana revenue. Flagged tips are larger than the fare or repeated between the same customer and driver, so they are worth a look." />
    <div className="mb-4 grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Passed to drivers</p><p className="mt-1 text-2xl font-extrabold text-slate-900">{data ? money(data.summary.totalAmount) : '…'}</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Tips</p><p className="mt-1 text-2xl font-extrabold text-slate-900">{data ? data.summary.count.toLocaleString() : '…'}</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Flagged</p><p className="mt-1 text-2xl font-extrabold text-amber-700">{data ? data.summary.flagged.toLocaleString() : '…'}</p></div>
    </div>
    <div className="mb-3 flex items-center justify-between gap-3">
      <StatusTabs value={tab} onChange={setTab} tabs={[{ key: 'all', label: 'All tips', count: data?.summary.count ?? 0 }, { key: 'flagged', label: 'Flagged', count: data?.summary.flagged ?? 0, tone: 'amber' }]} />
      <select value={days} onChange={e => setDays(Number(e.target.value))} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
        <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
      </select>
    </div>
    {msg && <div className="mb-4 rounded-xl border border-slate-200 bg-white p-3 text-sm">{msg}</div>}
    {rows.length === 0 ? <EmptyState title="No tips yet" hint="Tips appear here once the feature is switched on and customers start thanking their drivers." /> :
    <TableCard><table className="w-full min-w-[760px] text-left text-sm">
      <thead><tr>{['When', 'From', 'To driver', 'Amount', 'Paid by', 'Job', 'Flag'].map(h => <th key={h} className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map(r => <tr key={r.id}>
        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">{new Date(r.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kigali' })}</td>
        <td className="px-4 py-3">{r.from}</td>
        <td className="px-4 py-3">{r.to}</td>
        <td className="whitespace-nowrap px-4 py-3 font-extrabold text-slate-900">{money(r.amount)}</td>
        <td className="px-4 py-3 text-xs">{r.method === 'WALLET' ? 'Wallet' : 'Mobile money'}</td>
        <td className="px-4 py-3 text-xs text-slate-500">{r.job}</td>
        <td className="px-4 py-3">{r.flagged ? <span className="rounded-full bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-700">{(r.flagReason || '').replace('TIP_EXCEEDS_FARE', 'Bigger than fare').replace('REPEAT_PAIR', 'Repeat pair').replace(',', ' · ')}</span> : '—'}</td>
      </tr>)}</tbody></table></TableCard>}
  </>;
}
