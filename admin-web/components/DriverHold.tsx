'use client';

import { useState } from 'react';
import { api } from '../lib/api/client';

const field = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const say = (e: any) => String(e?.message ?? 'That did not work');

export function HoldForm({ driverId, onDone, startOpen = false }: { driverId: string; onDone: () => void; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [hours, setHours] = useState('24');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) return <button onClick={() => setOpen(true)} className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-50">Take offline</button>;
  return (
    <div className="mt-2 space-y-2 rounded-lg bg-red-50 p-3">
      <div className="flex gap-2">
        <select className={field} value={hours} onChange={e => setHours(e.target.value)} aria-label="How long">
          <option value="2">2 hours</option><option value="12">12 hours</option><option value="24">1 day</option><option value="72">3 days</option><option value="168">1 week</option>
        </select>
        <input className={`${field} flex-1`} value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason (required)" />
      </div>
      {err && <p className="text-xs font-semibold text-red-700">{err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} onClick={async () => { setBusy(true); setErr(''); try { await api.post(`/admin/cancellations/drivers/${driverId}/hold`, { hours: Number(hours), reason }); setOpen(false); onDone(); } catch (e) { setErr(say(e)); } setBusy(false); }} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Take offline now</button>
        <button onClick={() => setOpen(false)} className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200">Back</button>
      </div>
    </div>
  );
}
