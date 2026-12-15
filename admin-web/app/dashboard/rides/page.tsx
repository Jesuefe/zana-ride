'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { getTrips } from '../../../lib/api/admin';
import { PageHeader, StatusTabs, StatusBadge, SearchBox, EmptyState, TableCard } from '../../../components/ui';

const ACTIVE = ['REQUESTED', 'SEARCHING', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'];

export default function RidesPage() {
  const [trips, setTrips] = useState<any[]>([]);
  const [tab, setTab] = useState('ACTIVE');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const load = () => getTrips().then(t => setTrips(t || [])).catch(() => {}).finally(() => setLoading(false));
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, []);

  const n = (f: (t: any) => boolean) => trips.filter(f).length;
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return trips.filter(t => tab === 'ALL' ? true : tab === 'ACTIVE' ? ACTIVE.includes(t.status) : tab === 'DONE' ? t.status === 'RIDE_COMPLETED' : String(t.status).includes('CANCEL'))
      .filter(t => !term || [t.customer?.firstName, t.customer?.lastName, t.driver?.user?.firstName, t.pickupAddress, t.destinationAddress].some((v: any) => String(v || '').toLowerCase().includes(term)));
  }, [trips, tab, q]);

  return (
    <>
      <PageHeader eyebrow="Operations" title="Rides" desc="All trips, with live ones first. Refreshes every 20 seconds."
        actions={<><SearchBox value={q} onChange={setQ} placeholder="Rider, driver or place" /><button onClick={() => { setLoading(true); load(); }} aria-label="Refresh" className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={16} /></button></>} />
      <StatusTabs value={tab} onChange={setTab} tabs={[
        { key: 'ACTIVE', label: 'Live now', count: n(t => ACTIVE.includes(t.status)), tone: 'amber' },
        { key: 'DONE', label: 'Completed', count: n(t => t.status === 'RIDE_COMPLETED'), tone: 'green' },
        { key: 'CANCELLED', label: 'Cancelled', count: n(t => String(t.status).includes('CANCEL')), tone: 'red' },
        { key: 'ALL', label: 'All', count: trips.length },
      ]} />
      {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading rides…</div>
        : shown.length === 0 ? <EmptyState title="No rides here" />
        : <TableCard><table className="w-full text-sm">
          <thead><tr className="text-left">{['Customer', 'Driver', 'Type', 'Route', 'Fare', 'Status', 'Requested', ''].map(h => <th key={h} className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map(t => (
              <tr key={t.id}>
                <td className="px-4 font-bold text-slate-900">{t.customer?.firstName} {t.customer?.lastName}</td>
                <td className="px-4 text-slate-700">{t.driver?.user?.firstName ?? '—'}</td>
                <td className="px-4"><StatusBadge status="INFO" label={t.serviceType} /></td>
                <td className="max-w-[16rem] px-4 text-xs text-slate-600"><p className="truncate">{t.pickupAddress}</p><p className="truncate text-slate-400">→ {t.destinationAddress}</p></td>
                <td className="whitespace-nowrap px-4 font-semibold">{(t.finalFare ?? t.estimatedFare)?.toLocaleString()} RWF</td>
                <td className="px-4"><StatusBadge status={t.status === 'RIDE_COMPLETED' ? 'COMPLETED' : t.status} /></td>
                <td className="whitespace-nowrap px-4 text-xs text-slate-500">{new Date(t.requestedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kigali' })}</td>
                <td className="px-4"><Link href={`/dashboard/rides/detail?id=${t.id}`} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-[#00806A] hover:bg-[#E3F5F1]">View</Link></td>
              </tr>
            ))}
          </tbody></table></TableCard>}
    </>
  );
}
