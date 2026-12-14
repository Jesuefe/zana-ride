'use client';
import { useEffect, useState } from 'react';
import AdminShell from '../../../components/AdminShell';
import { getPointsSummary } from '../../../lib/api/admin';

const rwf = (n: number) => `${Number(n || 0).toLocaleString()} RWF`;
const PERIODS: [string, number | undefined][] = [['All time', undefined], ['Last 30 days', 30], ['Last 7 days', 7]];

function Card({ title, value, sub }: { title: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      <p className="mt-1 text-2xl font-black text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

export default function PointsPage() {
  const [days, setDays] = useState<number | undefined>(undefined);
  const [s, setS] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => { setS(null); setError(''); getPointsSummary(days).then(setS).catch(() => setError('Could not load the points summary.')); }, [days]);

  return (
    <AdminShell>
      <div className="space-y-6 p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">Zana Points</h1>
            <p className="text-sm text-slate-500">1 point for every {Number(s?.spendPerPoint ?? 10000).toLocaleString()} RWF a customer spends. 1 point is worth {s?.pointValueRwf ?? 50} RWF (0.5% back).</p>
          </div>
          <div className="flex gap-2">
            {PERIODS.map(([label, d]) => (
              <button key={label} onClick={() => setDays(d)} className={`rounded-xl px-3 py-2 text-xs font-bold ${days === d ? 'bg-zana-primary text-white' : 'border border-slate-200 bg-white text-slate-700'}`}>{label}</button>
            ))}
          </div>
        </div>
        {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
        {!s && !error && <p className="text-sm text-slate-500">Loading…</p>}
        {s && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card title="Points issued" value={s.issuedPoints.toLocaleString()} sub={`Cost to Zana: ${rwf(s.issuedValueRwf)} on ${rwf(s.spendCoveredRwf)} of spend`} />
              <Card title="Points redeemed" value={s.redeemedPoints.toLocaleString()} sub={`Paid into wallets: ${rwf(s.redeemedValueRwf)}`} />
              <Card title="Points still owed" value={s.outstandingPoints.toLocaleString()} sub={`Liability: ${rwf(s.outstandingLiabilityRwf)} (${s.holdersWithBalance} customers)`} />
              <Card title="Spend not yet a point" value={rwf(s.unconvertedSpendRwf)} sub="Carried toward each customer's next point" />
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
              <p className="font-bold text-slate-900">How it is booked</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>Points are earned when an order, parcel or ride is completed, once per purchase.</li>
                <li>Each point earned is a Zana expense of {s.pointValueRwf} RWF and a liability until redeemed.</li>
                <li>Redeeming moves the points out and puts the money into the customer's wallet, with a wallet record.</li>
                <li>Issued − redeemed = still owed, so the three cards above always reconcile.</li>
              </ul>
            </div>
          </>
        )}
      </div>
    </AdminShell>
  );
}
