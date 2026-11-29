'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/api/client';

type ZoneRow = {
  zoneId: string; zoneName: string; requested: number; matched: number; completed: number;
  noDriver: number; customerCancelled: number; driverCancelled: number; surged: number;
  matchRate: number | null; medianAcceptSecs: number | null; p90AcceptSecs: number | null; medianPickupMins: number | null;
};
type Metrics = { hours: number; driversOnlineNow: number | null; total: ZoneRow; zones: ZoneRow[] };

const RANGES = [{ h: 1, label: '1 hour' }, { h: 24, label: '24 hours' }, { h: 168, label: '7 days' }];

function rateClass(r: number | null) {
  if (r === null) return 'text-gray-400';
  if (r >= 85) return 'text-emerald-700';
  if (r >= 65) return 'text-amber-700';
  return 'text-red-700';
}
const secs = (s: number | null) => (s === null ? '—' : s < 90 ? `${Math.round(s)}s` : `${(s / 60).toFixed(1)}m`);

export default function RideDispatchMetrics() {
  const [hours, setHours] = useState(24);
  const [data, setData] = useState<Metrics | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stop = false;
    const load = () => api.get<Metrics>(`/surge/admin/dispatch?hours=${hours}`)
      .then(r => { if (!stop) { setData(r); setError(''); } })
      .catch(() => { if (!stop) setError('Could not load ride dispatch numbers.'); });
    load();
    const t = setInterval(load, 60000);
    return () => { stop = true; clearInterval(t); };
  }, [hours]);

  const t = data?.total;
  return (
    <section className="mb-8">
      <div className="flex items-end justify-between mb-3 gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-black text-gray-900">Ride matching by zone</h2>
          <p className="text-sm text-gray-500">How fast riders get a driver, and where requests go unanswered.</p>
        </div>
        <div className="flex bg-gray-100 rounded-xl p-1">
          {RANGES.map(r => (
            <button key={r.h} onClick={() => setHours(r.h)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg ${hours === r.h ? 'bg-white shadow text-gray-900' : 'text-gray-500'}`}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}

      {t && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
          {[
            { v: t.requested, l: 'Ride requests' },
            { v: t.matchRate === null ? '—' : `${t.matchRate}%`, l: 'Got a driver', cls: rateClass(t.matchRate) },
            { v: secs(t.medianAcceptSecs), l: `Typical wait for a driver (slowest 10%: ${secs(t.p90AcceptSecs)})` },
            { v: t.noDriver, l: 'No driver found', cls: t.noDriver ? 'text-red-700' : undefined },
            { v: data?.driversOnlineNow ?? '—', l: 'Drivers online now' },
          ].map((k, i) => (
            <div key={i} className="bg-white rounded-2xl border border-gray-100 p-4">
              <p className={`text-2xl font-black ${k.cls ?? 'text-gray-900'}`}>{k.v}</p>
              <p className="text-xs text-gray-500 mt-1">{k.l}</p>
            </div>
          ))}
        </div>
      )}

      {data && data.zones.length === 0 && (
        <p className="text-sm text-gray-500 bg-white rounded-2xl border border-gray-100 p-4">No ride requests in this period.</p>
      )}

      {data && data.zones.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-gray-500 border-b border-gray-100">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Zone</th>
                <th className="px-3 py-2.5 font-semibold text-right">Requests</th>
                <th className="px-3 py-2.5 font-semibold text-right">Got a driver</th>
                <th className="px-3 py-2.5 font-semibold text-right">Wait for driver</th>
                <th className="px-3 py-2.5 font-semibold text-right">Driver to pickup</th>
                <th className="px-3 py-2.5 font-semibold text-right">No driver</th>
                <th className="px-3 py-2.5 font-semibold text-right">Cancelled (rider / driver)</th>
                <th className="px-3 py-2.5 font-semibold text-right">Surge fares</th>
              </tr>
            </thead>
            <tbody>
              {data.zones.map(z => (
                <tr key={z.zoneId} className="border-b border-gray-50 last:border-0">
                  <td className="px-4 py-2.5 font-semibold text-gray-900">{z.zoneName}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{z.requested}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums font-bold ${rateClass(z.matchRate)}`}>{z.matchRate === null ? '—' : `${z.matchRate}%`}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{secs(z.medianAcceptSecs)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{z.medianPickupMins === null ? '—' : `${z.medianPickupMins} min`}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${z.noDriver ? 'text-red-700 font-bold' : ''}`}>{z.noDriver}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{z.customerCancelled} / {z.driverCancelled}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{z.surged}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
