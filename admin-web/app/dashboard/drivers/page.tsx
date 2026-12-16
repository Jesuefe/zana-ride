'use client';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Check, X, Pause, RefreshCw } from 'lucide-react';
import { HoldForm } from '../../../components/DriverHold';
import { getDrivers, approveDriver, rejectDriver, suspendDriver } from '../../../lib/api/admin';
import DriverReviewDrawer from '../../../components/DriverReviewDrawer';
import { PageHeader, StatusTabs, StatusBadge, SearchBox, EmptyState, Avatar, TableCard } from '../../../components/ui';

export default function DriversPage() {
  const [drivers, setDrivers] = useState<any[]>([]);
  const [tab, setTab] = useState('PENDING');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<any>(null);
  const [holdFor, setHoldFor] = useState<string | null>(null);

  const load = () => getDrivers().then(d => setDrivers(d || [])).catch(() => {}).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);

  const count = (s: string) => drivers.filter(d => d.approvalStatus === s).length;
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return drivers
      .filter(d => tab === 'ALL' || d.approvalStatus === tab)
      .filter(d => !term || [d.user?.firstName, d.user?.lastName, d.user?.phone, d.plate, d.vehicle].some((v: any) => String(v || '').toLowerCase().includes(term)));
  }, [drivers, tab, q]);

  const act = async (id: string, fn: () => Promise<any>) => { setBusy(id); try { await fn(); await load(); } finally { setBusy(''); } };

  return (
    <>
      <PageHeader eyebrow="People" title="Drivers" desc="Approve new drivers, suspend problem accounts and see who is online."
        actions={<><SearchBox value={q} onChange={setQ} placeholder="Name, phone or plate" /><button onClick={() => { setLoading(true); load(); }} aria-label="Refresh" className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={16} /></button></>} />
      <StatusTabs value={tab} onChange={setTab} tabs={[
        { key: 'PENDING', label: 'Pending approval', count: count('PENDING'), tone: 'amber' },
        { key: 'APPROVED', label: 'Approved', count: count('APPROVED'), tone: 'green' },
        { key: 'REJECTED', label: 'Rejected', count: count('REJECTED'), tone: 'red' },
        { key: 'SUSPENDED', label: 'Suspended', count: count('SUSPENDED') },
        { key: 'ALL', label: 'All', count: drivers.length },
      ]} />
      {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading drivers…</div>
        : shown.length === 0 ? <EmptyState title={tab === 'PENDING' ? 'No drivers waiting for approval' : 'No drivers here'} hint={q ? 'Try a different search.' : undefined} />
        : <TableCard><table className="w-full text-sm">
          <thead><tr className="text-left">{['Driver', 'Vehicle', 'Service', 'Status', 'Online', ''].map(h => <th key={h} className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map(d => (
              <Fragment key={d.id}>
              <tr onClick={() => setOpen(d)} className="cursor-pointer hover:bg-slate-50">
                <td className="px-4"><div className="flex items-center gap-3"><Avatar name={`${d.user?.firstName || ''} ${d.user?.lastName || ''}`} /><div><p className="font-bold text-slate-900">{d.user?.firstName} {d.user?.lastName}</p><p className="text-xs text-slate-500">{d.user?.phone}</p></div></div></td>
                <td className="px-4"><p className="font-semibold text-slate-800">{d.vehicle || '—'}</p><p className="text-xs text-slate-500">{d.plate || 'No plate'}</p></td>
                <td className="px-4"><StatusBadge status="INFO" label={d.serviceType || '—'} /></td>
                <td className="px-4"><StatusBadge status={d.approvalStatus} /></td>
                <td className="px-4"><StatusBadge status={d.onlineStatus} /></td>
                <td className="px-4"><div className="flex justify-end gap-1.5" onClick={e => e.stopPropagation()}><button onClick={() => setOpen(d)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700">Review uploads</button>
                  {d.approvalStatus !== 'APPROVED' && <button disabled={busy === d.id} onClick={() => act(d.id, () => approveDriver(d.id))} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"><Check size={13} /> Approve</button>}
                  {d.approvalStatus === 'PENDING' && <button disabled={busy === d.id} onClick={() => act(d.id, () => rejectDriver(d.id))} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><X size={13} /> Reject</button>}
                  {d.approvalStatus === 'APPROVED' && <button onClick={() => setHoldFor(holdFor === d.id ? null : d.id)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-50">Take offline</button>}
                  {d.approvalStatus === 'APPROVED' && <button disabled={busy === d.id} onClick={() => act(d.id, () => suspendDriver(d.id))} className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-50"><Pause size={13} /> Suspend</button>}
                </div></td>
              </tr>
              {holdFor === d.id && <tr><td colSpan={6} className="bg-red-50/50 px-4 py-2"><HoldForm driverId={d.id} startOpen onDone={() => { setHoldFor(null); void load(); }} /></td></tr>}
              </Fragment>
            ))}
          </tbody></table></TableCard>}
      {open && <DriverReviewDrawer driver={open} onClose={() => setOpen(null)} onChanged={load} />}
    </>
  );
}
