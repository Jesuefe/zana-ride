'use client';

import { useEffect, useState } from 'react';
import { X, Phone, CheckCircle, Clock, ExternalLink } from 'lucide-react';
import { api } from '../../lib/api/client';
import SafetyMap from './SafetyMap';
import { SosAlert, SosEvent, fullName, shortId, kigali, fmtDuration } from './types';

const statusStyle: Record<string, string> = {
  ACTIVE: 'bg-red-100 text-red-700 border-red-200',
  ACKNOWLEDGED: 'bg-amber-100 text-amber-800 border-amber-200',
  RESOLVED: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};
export const StatusPill = ({ status }: { status: string }) => <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusStyle[status] ?? 'bg-slate-100 text-slate-600 border-slate-200'}`}>{status}</span>;

export default function IncidentDetail({ alert, now, onClose, onChanged }: { alert: SosAlert; now: number; onClose: () => void; onChanged: () => void }) {
  const [events, setEvents] = useState<SosEvent[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'ack' | 'resolve' | null>(null);
  const [confirmResolve, setConfirmResolve] = useState(false);
  const [error, setError] = useState('');

  const loadEvents = () => api.get<SosEvent[]>(`/sos/${alert.id}/events`).then(setEvents).catch(() => setEvents([]));
  useEffect(() => { void loadEvents(); setNote(''); setConfirmResolve(false); setError(''); /* eslint-disable-next-line */ }, [alert.id, alert.status]);

  const act = async (kind: 'ack' | 'resolve') => {
    setBusy(kind); setError('');
    try {
      await api.patch(`/sos/${alert.id}/${kind === 'ack' ? 'acknowledge' : 'resolve'}`, { note });
      setNote(''); setConfirmResolve(false); onChanged(); void loadEvents();
    } catch {
      setError(kind === 'ack' ? 'Could not acknowledge. The alert is still active; try again.' : 'Could not resolve the incident. Try again.');
    } finally { setBusy(null); }
  };

  const elapsed = fmtDuration(Math.max(0, Math.floor((now - new Date(alert.createdAt).getTime()) / 1000)));
  const ackSec = alert.acknowledgedAt ? Math.max(0, Math.round((new Date(alert.acknowledgedAt).getTime() - new Date(alert.createdAt).getTime()) / 1000)) : null;
  const driver = alert.trip?.driver;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50" onClick={onClose}>
      <aside className="h-full w-full max-w-2xl overflow-y-auto bg-[#EEF2F6] shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <div>
            <p className="font-mono text-xs font-bold text-slate-500">{shortId(alert.id)}</p>
            <p className="text-lg font-black text-slate-900">{alert.role === 'DRIVER' ? 'Driver' : 'Passenger'} SOS · {fullName(alert.customer)}</p>
          </div>
          <div className="flex items-center gap-2"><StatusPill status={alert.status} /><button onClick={onClose} aria-label="Close" className="rounded-lg border border-slate-200 p-2 hover:bg-slate-50"><X size={16} /></button></div>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-bold uppercase text-slate-500">Elapsed</p><p className="mt-1 font-mono text-lg font-black text-red-600">{alert.status === 'RESOLVED' ? '—' : elapsed}</p></div>
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-bold uppercase text-slate-500">Time to acknowledge</p><p className="mt-1 text-lg font-black text-slate-900">{fmtDuration(ackSec)}</p></div>
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-bold uppercase text-slate-500">Triggered (Kigali)</p><p className="mt-1 text-xs font-bold text-slate-900">{kigali(alert.createdAt)}</p></div>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-4"><p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">Location</p><SafetyMap alert={alert} /></section>

          <section className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{alert.role === 'DRIVER' ? 'Driver in distress' : 'Passenger in distress'}</p>
              <p className="mt-2 font-black text-slate-900">{fullName(alert.customer)}</p><p className="text-sm text-slate-600">{alert.customer.phone}</p>
              <a href={`tel:${alert.customer.phone}`} className="mt-3 flex items-center justify-center gap-2 rounded-lg bg-[#00806A] py-2.5 text-sm font-bold text-white"><Phone size={14} /> Call</a>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Trip</p>
              {alert.trip ? <>
                <p className="mt-2 text-sm text-slate-800">{alert.trip.pickupAddress}</p><p className="text-xs text-slate-400">to</p><p className="text-sm text-slate-800">{alert.trip.destinationAddress}</p>
                {driver && <p className="mt-2 text-xs text-slate-600">Driver {fullName(driver.user)} · {driver.vehicle} · {driver.plate}</p>}
                {driver && <a href={`tel:${driver.user.phone}`} className="mt-3 flex items-center justify-center gap-2 rounded-lg border border-slate-300 py-2.5 text-sm font-bold text-slate-800"><Phone size={14} /> Call driver</a>}
              </> : <p className="mt-2 text-sm text-slate-500">Not linked to a trip.</p>}
              {alert.tripId && <p className="mt-2 font-mono text-[11px] text-slate-500">Trip {alert.tripId.slice(0, 12)}</p>}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Response</p>
            {alert.status !== 'RESOLVED' && <>
              <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={2000} rows={3} placeholder="Who was contacted, what was agreed, outcome…" className="mt-2 w-full rounded-lg border border-slate-300 p-3 text-sm outline-none focus:border-[#00806A]" />
              <p className="mb-3 text-[11px] text-slate-500">Notes are recorded permanently in the audit trail.</p>
              {error && <p className="mb-2 rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-700">{error}</p>}
              <div className="grid gap-2 md:grid-cols-3">
                {alert.status === 'ACTIVE' && <button onClick={() => act('ack')} disabled={busy !== null} className="flex items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 text-sm font-bold text-white disabled:opacity-50"><CheckCircle size={14} />{busy === 'ack' ? 'Saving…' : 'Acknowledge'}</button>}
                {alert.status === 'ACKNOWLEDGED' && !confirmResolve && <button onClick={() => setConfirmResolve(true)} className="flex items-center justify-center gap-2 rounded-lg bg-emerald-600 py-2.5 text-sm font-bold text-white"><CheckCircle size={14} />Resolve</button>}
                {confirmResolve && <button onClick={() => act('resolve')} disabled={busy !== null} className="flex items-center justify-center gap-2 rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy === 'resolve' ? 'Saving…' : 'Confirm: close this incident'}</button>}
                {confirmResolve && <button onClick={() => setConfirmResolve(false)} className="rounded-lg border border-slate-300 py-2.5 text-sm font-bold text-slate-700">Cancel</button>}
                <a href="tel:112" className="flex items-center justify-center gap-2 rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white"><Phone size={14} />Call 112</a>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">Nothing is dialled automatically. A person must tap Call.</p>
            </>}
            {alert.status === 'RESOLVED' && <p className="mt-2 text-sm text-emerald-700">This incident is resolved.</p>}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">Activity timeline</p>
            {events.length === 0 ? <p className="text-sm text-slate-500">No recorded activity yet.</p> : <ol className="space-y-3">{events.map(ev => {
              let n = ''; try { n = ev.afterJson ? JSON.parse(ev.afterJson).note || '' : ''; } catch { /* not JSON */ }
              return <li key={ev.id} className="border-l-2 border-slate-300 pl-3"><p className="text-sm font-bold text-slate-900">{ev.action.replaceAll('_', ' ')}</p><p className="text-[11px] text-slate-500"><Clock size={10} className="mr-1 inline" />{ev.actor ? `${fullName(ev.actor)} (${ev.actor.role})` : 'System'} · {kigali(ev.createdAt)}</p>{n && <p className="mt-1 text-sm text-slate-700">{n}</p>}</li>;
            })}</ol>}
          </section>
          <p className="text-center text-[11px] text-slate-400"><ExternalLink size={10} className="mr-1 inline" />Phone numbers and locations are visible to administrators only.</p>
        </div>
      </aside>
    </div>
  );
}
