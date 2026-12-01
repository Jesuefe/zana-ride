'use client';
import { useEffect, useState } from 'react';
import AdminShell from '../../../components/AdminShell';
import { api } from '../../../lib/api/client';

const money = (n: number) => `RWF ${Number(n || 0).toLocaleString('en-US')}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);
type Row = { id: string; at: string; type: string; direction: string; amount: number; status: string; method: string; reference: string; party?: string | null; description: string; orderId?: string | null };
const DIR_STYLE: Record<string, string> = { IN: 'text-emerald-700', OUT: 'text-rose-700', REVENUE: 'text-[#00806A]', EXPOSURE: 'text-amber-700' };

export default function FinanceFlowPage() {
  const [from, setFrom] = useState(iso(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(iso(new Date()));
  const [direction, setDirection] = useState(''); const [type, setType] = useState(''); const [status, setStatus] = useState(''); const [q, setQ] = useState('');
  const [sum, setSum] = useState<any>(null); const [rows, setRows] = useState<Row[]>([]); const [total, setTotal] = useState(0);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams({ from, to });
      const f = new URLSearchParams({ from, to, limit: '500' });
      if (direction) f.set('direction', direction); if (type) f.set('type', type); if (status) f.set('status', status); if (q) f.set('q', q);
      const [s, t] = await Promise.all([api.get<any>(`/admin/finance-flow/summary?${qs}`), api.get<any>(`/admin/finance-flow/transactions?${f}`)]);
      setSum(s); setRows(t.rows ?? []); setTotal(t.total ?? 0);
    } catch (e: any) { setError(e?.message || 'Could not load the financial overview.'); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const exportCsv = () => {
    const head = ['Date', 'Type', 'Direction', 'Amount RWF', 'Status', 'Method', 'Reference', 'Party', 'Order', 'Description'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [head.join(','), ...rows.map(r => [r.at, r.type, r.direction, r.amount, r.status, r.method, r.reference, r.party, r.orderId, r.description].map(esc).join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `zana-transactions-${from}-to-${to}.csv`; a.click();
  };

  const Card = ({ label, value, hint }: { label: string; value: string; hint: string }) => (
    <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold">{value}</p><p className="mt-1 text-xs text-slate-500">{hint}</p></div>
  );

  return <AdminShell><div className="space-y-6">
    <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#00806A]">Finance</p><h2 className="mt-1 text-3xl font-bold">Financial Overview</h2><p className="mt-2 text-sm text-slate-500">Every movement of real money in and out, kept separate from Zana revenue and from cash owed by drivers.</p></div>
    {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
    <div className="flex flex-wrap items-end gap-2 text-xs">
      <label>From<input type="date" value={from} onChange={e => setFrom(e.target.value)} className="mt-1 block rounded-lg border p-2" /></label>
      <label>To<input type="date" value={to} onChange={e => setTo(e.target.value)} className="mt-1 block rounded-lg border p-2" /></label>
      <button onClick={load} disabled={loading} className="rounded-lg bg-[#008F77] px-4 py-2 font-bold text-white">{loading ? 'Loading…' : 'Apply'}</button>
    </div>
    {sum && <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
      <Card label="Money received" value={money(sum.moneyReceived)} hint="Top-ups and mobile-money payments" />
      <Card label="Money paid out" value={money(sum.moneyPaidOut)} hint="Withdrawals and market-run payouts sent" />
      <Card label="Zana revenue" value={money(sum.zanaRevenue)} hint="Commission, markup share, fee margin" />
      <Card label="Pending payouts" value={money(sum.pendingPayouts)} hint={`${sum.pendingPayoutCount} market payouts still settling`} />
      <Card label="Cash owed by drivers" value={money(sum.cashExposureOutstanding)} hint="Not counted as money received" />
    </div>}
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-end gap-2 text-xs">
        <label>Direction<select value={direction} onChange={e => setDirection(e.target.value)} className="mt-1 block rounded-lg border p-2"><option value="">All</option><option value="IN">In</option><option value="OUT">Out</option><option value="REVENUE">Revenue</option><option value="EXPOSURE">Cash exposure</option></select></label>
        <label>Type<select value={type} onChange={e => setType(e.target.value)} className="mt-1 block rounded-lg border p-2"><option value="">All</option>{['WALLET_TOPUP', 'WALLET_WITHDRAWAL', 'WITHDRAWAL_FEE', 'WITHDRAWAL_FEE_MARGIN', 'MARKET_FLOAT_PAYOUT', 'MARKET_EARNINGS_PAYOUT', 'MARKET_MARKUP_ZANA_SHARE', 'COMMISSION', 'CASH_EXPOSURE', 'ORDER_PAYMENT', 'DELIVERY_PAYMENT', 'RIDE_PAYMENT'].map(x => <option key={x} value={x}>{x.replace(/_/g, ' ').toLowerCase()}</option>)}</select></label>
        <label>Status<input value={status} onChange={e => setStatus(e.target.value)} placeholder="e.g. COMPLETED" className="mt-1 block rounded-lg border p-2" /></label>
        <label>Search<input value={q} onChange={e => setQ(e.target.value)} placeholder="reference, phone, order" className="mt-1 block rounded-lg border p-2" /></label>
        <button onClick={load} className="rounded-lg border px-3 py-2 font-bold">Filter</button>
        <button onClick={exportCsv} disabled={!rows.length} className="rounded-lg border px-3 py-2 font-bold disabled:opacity-40">Export CSV</button>
        <span className="ml-auto text-slate-500">{total} matching</span>
      </div>
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead><tr className="border-b text-slate-500">{['Date', 'Transaction', 'Direction', 'Amount', 'Status', 'Method', 'Reference', 'Party'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r.id} className="border-b"><td className="p-2 whitespace-nowrap">{new Date(r.at).toLocaleString()}</td><td className="p-2"><p className="font-semibold">{r.type.replace(/_/g, ' ').toLowerCase()}</p><p className="text-[10px] text-slate-500">{r.description}</p></td><td className={`p-2 font-bold ${DIR_STYLE[r.direction] ?? ''}`}>{r.direction}</td><td className="p-2 font-semibold">{money(r.amount)}</td><td className="p-2">{r.status}</td><td className="p-2">{r.method}</td><td className="p-2 font-mono text-[10px]">{r.reference}</td><td className="p-2">{r.party ?? '—'}</td></tr>)}
          {!rows.length && <tr><td colSpan={8} className="p-6 text-center text-slate-400">No transactions for these filters.</td></tr>}</tbody></table></div>
    </section>
  </div></AdminShell>;
}
