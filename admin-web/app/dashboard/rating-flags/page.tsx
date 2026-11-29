'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Star } from 'lucide-react';
import AdminShell from '../../../components/AdminShell';
import { api } from '../../../lib/api/client';

type U = { id: string; firstName: string | null; lastName: string | null; phone: string; role: string; status: string } | null;
type LowRating = { id: string; rating: number; comment: string | null; raterRole: string; createdAt: string; fromUser: U; toUser: U; trip: { id: string; pickupAddress: string | null; destinationAddress: string | null } | null };
type Flags = { days: number; lowRatings: LowRating[]; lowAverage: { user: U; average: number; count: number }[] };

const who = (u: U) => (u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.phone : 'Unknown');
const when = (v: string) => new Date(v).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kigali' });
const role = (r?: string) => (r === 'DRIVER' ? 'Driver' : r === 'CUSTOMER' ? 'Rider' : r ?? '');

export default function RatingFlagsPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Flags | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await api.get<Flags>('/admin/rating-flags?days=' + days)); }
    catch (e: any) { setError(e?.message || 'Could not load rating flags.'); }
    finally { setLoading(false); }
  }, [days]);
  useEffect(() => { void load(); }, [load]);

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-black">Rating flags</h1>
            <p className="mt-1 text-sm text-gray-500">Trips rated 2★ or lower, and drivers or riders averaging under 3.5★ across at least 5 ratings.</p>
          </div>
          <div className="flex gap-2">
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border bg-white px-3 py-2 text-sm">
              {[7, 30, 90, 365].map((d) => <option key={d} value={d}>Last {d} days</option>)}
            </select>
            <button onClick={() => void load()} className="flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm font-semibold"><RefreshCw size={15} /> Refresh</button>
          </div>
        </div>
        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}

        <section className="rounded-2xl border bg-white">
          <h2 className="border-b px-5 py-4 font-black">Low averages</h2>
          {loading ? <p className="p-5 text-sm text-gray-500">Loading…</p> : !data?.lowAverage.length ? <p className="p-5 text-sm text-gray-500">Nobody is below 3.5★ right now.</p> : (
            <ul className="divide-y">
              {data.lowAverage.map((r) => (
                <li key={r.user?.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <div><p className="font-semibold">{who(r.user)}</p><p className="text-xs text-gray-500">{role(r.user?.role)} · {r.user?.phone} · {r.user?.status}</p></div>
                  <div className="text-right"><p className="flex items-center justify-end gap-1 font-black text-rose-700"><Star size={14} className="fill-rose-600 text-rose-600" />{r.average.toFixed(1)}</p><p className="text-xs text-gray-500">{r.count} ratings</p></div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border bg-white">
          <h2 className="border-b px-5 py-4 font-black">Low scores in the last {data?.days ?? days} days</h2>
          {loading ? <p className="p-5 text-sm text-gray-500">Loading…</p> : !data?.lowRatings.length ? <p className="p-5 text-sm text-gray-500">No trips rated 2★ or lower in this period.</p> : (
            <ul className="divide-y">
              {data.lowRatings.map((r) => (
                <li key={r.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{who(r.toUser)} <span className="text-xs font-normal text-gray-500">({role(r.toUser?.role)}) rated by {who(r.fromUser)}</span></p>
                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-black text-rose-800">{r.rating}★</span>
                  </div>
                  {r.comment && <p className="mt-1.5 text-sm text-gray-700">“{r.comment}”</p>}
                  <p className="mt-1.5 text-xs text-gray-500">{when(r.createdAt)}{r.trip ? ` · ${r.trip.pickupAddress ?? ''} → ${r.trip.destinationAddress ?? ''}` : ''}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AdminShell>
  );
}
