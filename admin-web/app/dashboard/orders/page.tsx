'use client';
import { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { getOrders } from '../../../lib/api/admin';
import OpsFixModal, { OpsFixButton, useCanFix } from '../../../components/OpsFix';
import { PageHeader, StatusTabs, StatusBadge, SearchBox, EmptyState, TableCard } from '../../../components/ui';

const GROUPS: { key: string; label: string; statuses: string[]; tone?: 'amber' | 'green' | 'red' | 'slate' }[] = [
  { key: 'NEW', label: 'New', statuses: ['PENDING'], tone: 'amber' },
  { key: 'PREP', label: 'In kitchen', statuses: ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'], tone: 'slate' },
  { key: 'ROAD', label: 'On the way', statuses: ['OUT_FOR_DELIVERY'], tone: 'slate' },
  { key: 'DONE', label: 'Delivered', statuses: ['DELIVERED'], tone: 'green' },
  { key: 'CANCELLED', label: 'Cancelled', statuses: ['CANCELLED'], tone: 'red' },
];

export default function OrdersPage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [tab, setTab] = useState('NEW');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const canFix = useCanFix();
  const [fixing, setFixing] = useState<any | null>(null);
  const load = () => getOrders().then(o => setOrders(o || [])).catch(() => {}).finally(() => setLoading(false));
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, []);

  const inGroup = (o: any, key: string) => key === 'ALL' || GROUPS.find(g => g.key === key)?.statuses.includes(o.status);
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return orders.filter(o => inGroup(o, tab)).filter(o => !term || [o.customer?.firstName, o.customer?.lastName, o.merchant?.businessName, o.id].some((v: any) => String(v || '').toLowerCase().includes(term)));
  }, [orders, tab, q]);

  return (
    <>
      <PageHeader eyebrow="Operations" title="Orders" desc="Every food and shop order, grouped by where it is right now. Refreshes every 20 seconds."
        actions={<><SearchBox value={q} onChange={setQ} placeholder="Customer or merchant" /><button onClick={() => { setLoading(true); load(); }} aria-label="Refresh" className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={16} /></button></>} />
      <StatusTabs value={tab} onChange={setTab} tabs={[...GROUPS.map(g => ({ key: g.key, label: g.label, tone: g.tone, count: orders.filter(o => inGroup(o, g.key)).length })), { key: 'ALL', label: 'All', count: orders.length }]} />
      {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading orders…</div>
        : shown.length === 0 ? <EmptyState title="No orders here" hint={q ? 'Try a different search.' : 'New orders will appear here automatically.'} />
        : <TableCard><table className="w-full text-sm">
          <thead><tr className="text-left">{['Customer', 'Merchant', 'Items', 'Total', 'Status', 'Placed', ''].map(h => <th key={h} className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map(o => (
              <tr key={o.id}>
                <td className="px-4 font-bold text-slate-900">{o.customer?.firstName} {o.customer?.lastName}</td>
                <td className="px-4 text-slate-700">{o.merchant?.businessName}</td>
                <td className="max-w-xs px-4 text-xs text-slate-600">{o.items?.map((i: any) => `${i.product?.name} ×${i.quantity}`).join(', ')}</td>
                <td className="whitespace-nowrap px-4 font-bold text-slate-900">{o.total?.toLocaleString()} RWF</td>
                <td className="px-4"><StatusBadge status={o.status} /></td>
                <td className="whitespace-nowrap px-4 text-xs text-slate-500">{new Date(o.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kigali' })}</td>
                <td className="px-4">{canFix && o.status !== 'CANCELLED' && <OpsFixButton onClick={() => setFixing(o)} />}</td>
              </tr>
            ))}
          </tbody></table></TableCard>}
      {fixing && <OpsFixModal kind="order" item={fixing} onClose={() => setFixing(null)} onDone={load} />}
    </>
  );
}
