'use client';
import { useEffect, useMemo, useState } from 'react';
import { StatusTabs } from '../../../components/ui';
import { getDeliveries } from '../../../lib/api/admin';
import OpsFixModal, { OpsFixButton, useCanFix } from '../../../components/OpsFix';
import { PageHeader, StatusBadge, EmptyState, TableCard } from '../../../components/ui';

export default function DeliveriesPage() {
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [preview, setPreview] = useState<any | null>(null);
  const canFix = useCanFix();
  const [fixing, setFixing] = useState<any | null>(null);
  const reload = () => getDeliveries().then(setDeliveries).catch(() => {});

  const [tab, setTab] = useState('ACTIVE');
  useEffect(() => { const load = () => getDeliveries().then(setDeliveries).catch(() => {}); load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, []);
  const ACTIVE = ['REQUESTED', 'COURIER_ASSIGNED', 'PICKED_UP'];
  const shown = useMemo(() => deliveries.filter(d => tab === 'ALL' ? true : tab === 'ACTIVE' ? ACTIVE.includes(d.status) : d.status === tab), [deliveries, tab]);
  const n = (f: (d: any) => boolean) => deliveries.filter(f).length;

  return (
    <>
      <div>
        <PageHeader eyebrow="Operations" title="Deliveries" desc="Parcels and food runs, with the active ones first. Refreshes every 20 seconds." />
        <StatusTabs value={tab} onChange={setTab} tabs={[
          { key: 'ACTIVE', label: 'Active now', count: n(d => ACTIVE.includes(d.status)), tone: 'amber' },
          { key: 'REQUESTED', label: 'Waiting for a courier', count: n(d => d.status === 'REQUESTED'), tone: 'amber' },
          { key: 'DELIVERED', label: 'Delivered', count: n(d => d.status === 'DELIVERED'), tone: 'green' },
          { key: 'CANCELLED', label: 'Cancelled', count: n(d => d.status === 'CANCELLED'), tone: 'red' },
          { key: 'ALL', label: 'All', count: deliveries.length },
        ]} />
        {shown.length === 0 ? <EmptyState title="No deliveries here" /> : <TableCard>
          <table className="w-full text-sm">
            <thead><tr className="text-left">
              {['Package','Item','From','Pickup','Dropoff','Fee','Status','Courier',''].map(h => <th key={h} className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map(d => (
                <tr key={d.id}>
                  <td className="px-4">
                    {d.imageUrl ? (
                      <button type="button" onClick={() => setPreview(d)} className="block group" title="View package photo">
                        <img src={d.imageUrl} alt="Package" className="h-14 w-14 rounded-lg border border-slate-200 object-cover group-hover:opacity-80" />
                      </button>
                    ) : (
                      <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[10px] text-slate-400">No photo</div>
                    )}
                  </td>
                  <td className="px-4 font-bold text-slate-900">{d.itemDescription}</td>
                  <td className="px-4 text-xs text-slate-600">{d.customer?.firstName ?? d.merchant?.businessName ?? '—'}</td>
                  <td className="max-w-40 truncate px-4 text-xs text-slate-600">{d.pickupAddress}</td>
                  <td className="max-w-40 truncate px-4 text-xs text-slate-600">{d.dropoffAddress}</td>
                  <td className="whitespace-nowrap px-4 font-semibold">{d.fee?.toLocaleString()} RWF</td>
                  <td className="px-4"><StatusBadge status={d.status} /></td>
                  <td className="px-4 text-xs">{d.driver?.user?.firstName ?? '—'}</td>
                  <td className="px-4">{canFix && d.status !== 'DELIVERED' && d.status !== 'CANCELLED' && <OpsFixButton onClick={() => setFixing(d)} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>}
        {fixing && <OpsFixModal kind="delivery" item={fixing} onClose={() => setFixing(null)} onDone={reload} />}
        {preview?.imageUrl && (
          <div className="fixed inset-0 z-50 bg-black/70 p-4 flex items-center justify-center" onClick={() => setPreview(null)}>
            <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-auto p-5" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">Package photo</h2>
                  <p className="text-xs text-gray-500 mt-1">{preview.trackingCode ?? preview.id}</p>
                </div>
                <button type="button" onClick={() => setPreview(null)} className="text-sm font-semibold text-gray-500 hover:text-gray-900">Close</button>
              </div>
              <img src={preview.imageUrl} alt="Delivery package" className="w-full max-h-[65vh] object-contain rounded-xl bg-gray-100" />
              <div className="mt-4 flex items-center justify-between gap-3">
                <p className="text-sm text-gray-600">{preview.itemDescription ?? 'Delivery package'}</p>
                <a href={preview.imageUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold text-zana-primary hover:underline">Open original image</a>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
