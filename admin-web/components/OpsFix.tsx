'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/api/client';

// Who may see the repair buttons. The API enforces the same rule; this only hides what would fail.
export function useCanFix() {
  const [ok, setOk] = useState(false);
  useEffect(() => { api.get<any>('/admin/me').then(m => setOk(m?.role === 'ADMIN' || m?.accessRole === 'OPERATIONS')).catch(() => setOk(false)); }, []);
  return ok;
}

const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED'];
const DELIVERY_STATUSES = ['REQUESTED', 'COURIER_ASSIGNED', 'PICKED_UP', 'DELIVERED', 'CANCELLED'];
const label = (s: string) => s.replaceAll('_', ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const say = (e: any) => {
  const m = String(e?.message ?? '');
  const map: Record<string, string> = {
    REASON_REQUIRED: 'Write a short reason (at least 5 characters).', NOT_REASSIGNABLE: 'Only a delivery that is assigned or picked up can be handed to another rider.',
    SAME_DRIVER: 'That rider already has it.', CHANGED_MEANWHILE: 'Someone else just changed this delivery. Refresh and look again.',
    ORDER_CAN_NO_LONGER_BE_CANCELLED: 'This order is too far along to cancel.', ALREADY_IN_THAT_STATUS: 'It is already in that status.', ORDER_NOT_PAID: 'The order has not been paid yet.',
  };
  return map[m] ?? (m && m.length < 160 ? m : 'That did not work.');
};

export function OpsFixButton({ onClick }: { onClick: () => void }) {
  return <button onClick={onClick} className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50">Fix</button>;
}

export default function OpsFixModal({ kind, item, onClose, onDone }: { kind: 'order' | 'delivery'; item: any; onClose: () => void; onDone: () => void }) {
  const [action, setAction] = useState<'status' | 'cancel' | 'reassign'>('status');
  const [status, setStatus] = useState(item.status);
  const [driverId, setDriverId] = useState('');
  const [reason, setReason] = useState('');
  const [cands, setCands] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const base = kind === 'order' ? 'orders' : 'deliveries';
  useEffect(() => {
    if (kind === 'delivery' && action === 'reassign') api.get<any[]>(`/admin/deliveries/${item.id}/candidates`).then(setCands).catch(() => setCands([]));
  }, [kind, action, item.id]);
  const canReassign = kind === 'delivery' && ['COURIER_ASSIGNED', 'PICKED_UP'].includes(item.status);
  const canCancel = kind === 'order' && ['PENDING', 'CONFIRMED'].includes(item.status);
  const ready = reason.trim().length >= 5 && (action !== 'reassign' || driverId) && (action !== 'status' || status !== item.status);
  const go = async () => {
    setBusy(true); setErr('');
    try {
      if (action === 'status') await api.post(`/admin/ops-fixes/${base}/${item.id}/status`, { status, reason });
      else if (action === 'cancel') await api.post(`/admin/ops-fixes/orders/${item.id}/cancel`, { reason });
      else await api.post(`/admin/ops-fixes/deliveries/${item.id}/reassign`, { driverId, reason });
      onDone(); onClose();
    } catch (e) { setErr(say(e)); }
    setBusy(false);
  };
  const tab = (k: typeof action, text: string) => <button onClick={() => { setAction(k); setErr(''); }} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${action === k ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-600'}`}>{text}</button>;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5" onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-black text-slate-900">Fix this {kind}</h2>
        <p className="mb-3 text-xs text-slate-500">Currently {label(item.status)}. Every fix is logged with your name and reason.</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {tab('status', 'Change status')}
          {canCancel && tab('cancel', 'Cancel order')}
          {canReassign && tab('reassign', 'Give to another rider')}
        </div>
        {action === 'status' && <select value={status} onChange={e => setStatus(e.target.value)} className={field + ' mb-3'}>{(kind === 'order' ? ORDER_STATUSES : DELIVERY_STATUSES).map(s => <option key={s} value={s}>{label(s)}</option>)}</select>}
        {action === 'cancel' && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">The customer is refunded as usual. This cannot be undone.</p>}
        {action === 'reassign' && <select value={driverId} onChange={e => setDriverId(e.target.value)} className={field + ' mb-3'}>
          <option value="">Choose a rider…</option>
          {cands.filter(c => c.id !== item.driverId).map(c => <option key={c.id} value={c.id}>{c.name} · {String(c.onlineStatus ?? '').toLowerCase()}{c.distanceKm != null ? ` · ${c.distanceKm} km` : ''}</option>)}
        </select>}
        <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={500} placeholder="Why? For example: rider offline for 40 minutes, customer waiting" className={field} />
        {err && <p className="mt-2 rounded-lg bg-red-50 p-2 text-xs text-red-700">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-600">Close</button>
          <button disabled={!ready || busy} onClick={go} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Apply fix'}</button>
        </div>
      </div>
    </div>
  );
}
