'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDownToLine, ArrowDownLeft, ShoppingBasket, Loader2 } from 'lucide-react';
import { api } from '../../../lib/api/client';

type Row = { id: string; kind: 'wallet' | 'market'; at: string; title: string; sub?: string; amount: number; status?: string };
const FILTERS = [['all', 'All'], ['in', 'Money in'], ['out', 'Withdrawals'], ['market', 'Market runs']] as const;
const day = (d: string) => new Date(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export default function EarningsHistoryPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');

  useEffect(() => {
    Promise.all([
      api.get<any[]>('/wallet/history?limit=100').catch(() => []),
      api.get<any[]>('/driver-market/earnings').catch(() => []),
    ]).then(([w, m]) => {
      const wr: Row[] = w.map(t => ({
        id: 'w' + t.id, kind: 'wallet', at: t.createdAt, amount: t.amount,
        title: t.description || (t.amount > 0 ? 'Money in' : 'Money out'),
        sub: t.fee ? `Fee ${Number(t.fee).toLocaleString()} RWF` : undefined, status: t.status,
      }));
      const mr: Row[] = m.map(s => ({
        id: 'm' + s.id, kind: 'market', at: s.paidAt || s.createdAt, amount: s.payoutAmount,
        title: 'Market run payout', sub: `Delivery ${Number(s.deliveryFee - s.deliveryCommission).toLocaleString()} + share ${Number(s.driverMarkupShare).toLocaleString()} RWF → your MoMo`,
        status: s.status === 'PAID' ? 'COMPLETED' : s.status,
      }));
      setRows([...wr, ...mr].sort((a, b) => +new Date(b.at) - +new Date(a.at)));
    });
  }, []);

  const shown = useMemo(() => (rows ?? []).filter(r =>
    filter === 'all' ? true : filter === 'in' ? r.kind === 'wallet' && r.amount > 0 : filter === 'out' ? r.kind === 'wallet' && r.amount < 0 : r.kind === 'market'), [rows, filter]);
  const groups = useMemo(() => {
    const g: [string, Row[]][] = [];
    for (const r of shown) { const k = day(r.at); const last = g[g.length - 1]; if (last && last[0] === k) last[1].push(r); else g.push([k, [r]]); }
    return g;
  }, [shown]);

  return (
    <div className="min-h-screen bg-gray-50 pb-10">
      <div className="bg-zana-primary-dark px-4 pt-12 pb-5">
        <button onClick={() => router.back()} className="mb-3 text-sm text-white/70">← Back</button>
        <h1 className="text-xl font-bold text-white">History</h1>
        <p className="mt-1 text-xs text-white/60">Wallet movements and market-run payouts</p>
      </div>
      <div className="sticky top-0 z-10 flex gap-2 overflow-x-auto bg-gray-50 px-4 py-3">
        {FILTERS.map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${filter === k ? 'bg-zana-primary text-white' : 'bg-white text-gray-600 border border-gray-200'}`}>{l}</button>
        ))}
      </div>
      <div className="space-y-4 px-4">
        {rows === null ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-gray-400" /></div>
          : groups.length === 0 ? <p className="py-16 text-center text-sm text-gray-400">Nothing here yet.</p>
          : groups.map(([d, list]) => (
            <div key={d}>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">{d}</p>
              <div className="divide-y divide-gray-100 rounded-2xl bg-white shadow-sm">
                {list.map(r => {
                  const Icon = r.kind === 'market' ? ShoppingBasket : r.amount > 0 ? ArrowDownLeft : ArrowDownToLine;
                  const tone = r.kind === 'market' ? 'bg-amber-50 text-amber-600' : r.amount > 0 ? 'bg-green-50 text-green-600' : 'bg-gray-100 text-gray-600';
                  return (
                    <div key={r.id} className="flex items-center gap-3 p-3.5">
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${tone}`}><Icon size={16} /></span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-900">{r.title}</p>
                        <p className="truncate text-[11px] text-gray-400">{new Date(r.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}{r.sub ? ` · ${r.sub}` : ''}</p>
                        {r.status && r.status !== 'COMPLETED' && <p className="text-[11px] font-semibold text-amber-600">{r.status === 'PENDING' ? 'Processing' : r.status}</p>}
                      </div>
                      <p className={`shrink-0 text-sm font-bold ${r.amount > 0 ? 'text-green-600' : 'text-gray-800'}`}>{r.amount > 0 ? '+' : ''}{Number(r.amount).toLocaleString()}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
