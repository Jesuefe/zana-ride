'use client';

import { useCallback, useEffect, useState } from 'react';
import { X, Phone, CheckCircle, Clock, ArrowUpCircle, UserPlus } from 'lucide-react';
import { api } from '../../lib/api/client';
import SafetyMap from './SafetyMap';
import { Detail, LEVEL_LABEL, Level, Officer, fullName, shortId, kigali, fmtDuration } from './types';

const statusStyle: Record<string, string> = {
  ACTIVE: 'bg-red-100 text-red-700 border-red-200',
  ACKNOWLEDGED: 'bg-amber-100 text-amber-800 border-amber-200',
  RESOLVED: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};
export const StatusPill = ({ status }: { status: string }) => <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusStyle[status] ?? 'bg-slate-100 text-slate-600 border-slate-200'}`}>{status}</span>;
export const LevelPill = ({ level }: { level?: number }) => (level ?? 1) > 1 ? <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${(level ?? 1) >= 3 ? 'bg-red-600 text-white' : 'bg-orange-100 text-orange-800'}`}>{LEVEL_LABEL[level ?? 1]}</span> : null;

export default function IncidentDetail({ id, level, myId, now, onClose, onChanged }: { id: string; level: Level; myId: string; now: number; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmResolve, setConfirmResolve] = useState(false);
  const [error, setError] = useState('');
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [assignTo, setAssignTo] = useState('');
  const [escLevel, setEscLevel] = useState('');
  const [escReason, setEscReason] = useState('');
  const manage = level === 'ADMIN' || level === 'MANAGER';
  const respond = manage || level === 'OFFICER';

  const load = useCallback(async () => {
    try { setD(await api.get<Detail>(`/safety/incidents/${id}`)); setLoadError(''); } catch { setLoadError('Could not load this incident.'); }
  }, [id]);
  useEffect(() => { setD(null); void load(); setNote(''); setConfirmResolve(false); setError(''); }, [id, load]);
  useEffect(() => { if (manage) api.get<Officer[]>('/safety/officers').then(r => setOfficers(r.filter(o => o.active && o.role !== 'SAFETY_AUDITOR'))).catch(() => setOfficers([])); }, [manage]);

  const run = async (key: string, path: string, body: object, okMsg?: string) => {
    setBusy(key); setError('');
    try { const nd = await api.post<Detail>(`/safety/incidents/${id}/${path}`, body); setD(nd); onChanged(); setNote(''); setConfirmResolve(false); setEscReason(''); setEscLevel(''); setAssignTo(''); void load(); }
    catch (e: any) { setError(e?.message && typeof e.message === 'string' && e.message.length < 160 ? e.message : okMsg ?? 'That did not work. Try again.'); }
    finally { setBusy(''); }
  };

  const a = d;
  const elapsed = a ? fmtDuration(Math.max(0, Math.floor((now - new Date(a.createdAt).getTime()) / 1000))) : '';
  const ackSec = a?.acknowledgedAt ? Math.max(0, Math.round((new Date(a.acknowledgedAt).getTime() - new Date(a.createdAt).getTime()) / 1000)) : null;
  const driver = a?.trip?.driver;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50" onClick={onClose}>
      <aside className="h-full w-full max-w-2xl overflow-y-auto bg-[#EEF2F6] shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <div><p className="font-mono text-xs font-bold text-slate-500">{shortId(id)}</p><p className="text-lg font-black text-slate-900">{a ? `${a.role === 'DRIVER' ? 'Driver' : 'Passenger'} SOS · ${fullName(a.customer)}` : 'Incident'}</p></div>
          <div className="flex items-center gap-2">{a && <><LevelPill level={a.level} /><StatusPill status={a.status} /></>}<button onClick={onClose} aria-label="Close" className="rounded-lg border border-slate-200 p-2 hover:bg-slate-50"><X size={16} /></button></div>
        </div>
        {!a ? <p className="p-8 text-center text-sm text-slate-500">{loadError || 'Loading…'}</p> : <div className="space-y-4 p-5">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-bold uppercase text-slate-500">Elapsed</p><p className="mt-1 font-mono text-lg font-black text-red-600">{a.status === 'RESOLVED' ? '—' : elapsed}</p></div>
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-bold uppercase text-slate-500">Time to acknowledge</p><p className="mt-1 text-lg font-black text-slate-900">{fmtDuration(ackSec)}</p></div>
            <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-bold uppercase text-slate-500">Triggered (Kigali)</p><p className="mt-1 text-xs font-bold text-slate-900">{kigali(a.createdAt)}</p></div>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-4"><p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">Location</p><SafetyMap alert={a} /></section>

          <section className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{a.role === 'DRIVER' ? 'Driver in distress' : 'Passenger in distress'}</p>
              <p className="mt-2 font-black text-slate-900">{fullName(a.customer)}</p><p className="text-sm text-slate-600">{a.customer.phone}</p>
              {(level !== 'AUDITOR') && <a href={`tel:${a.customer.phone}`} className="mt-3 flex items-center justify-center gap-2 rounded-lg bg-[#00806A] py-2.5 text-sm font-bold text-white"><Phone size={14} /> Call</a>}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Trip</p>
              {a.trip ? <>
                <p className="mt-2 text-sm text-slate-800">{a.trip.pickupAddress}</p><p className="text-xs text-slate-400">to</p><p className="text-sm text-slate-800">{a.trip.destinationAddress}</p>
                {driver && <p className="mt-2 text-xs text-slate-600">Driver {fullName(driver.user)} · {driver.vehicle} · {driver.plate} · {driver.user.phone}</p>}
              </> : <p className="mt-2 text-sm text-slate-500">Not linked to a trip.</p>}
              {a.tripId && <p className="mt-2 font-mono text-[11px] text-slate-500">Trip {a.tripId.slice(0, 12)}</p>}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Ownership and escalation</p>
            <p className="mt-2 text-sm text-slate-800">Responsible officer: <b>{a.assignee ? fullName(a.assignee) : 'Unassigned'}</b> · Level: <b>{LEVEL_LABEL[a.level ?? 1]}</b></p>
            {manage && a.status !== 'RESOLVED' && <div className="mt-3 grid gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <select value={assignTo} onChange={e => setAssignTo(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">{a.assignee ? 'Reassign to…' : 'Assign to…'}</option><option value={myId}>Me</option>{officers.filter(o => o.userId !== myId).map(o => <option key={o.id} value={o.userId}>{fullName(o)} ({o.openIncidents} open)</option>)}</select>
                <button disabled={!assignTo || busy !== ''} onClick={() => run('assign', 'assign', { officerId: assignTo, note })} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0B1F3A] py-2 text-sm font-bold text-white disabled:opacity-40"><UserPlus size={14} />{busy === 'assign' ? 'Saving…' : a.assignee ? 'Reassign' : 'Assign'}</button>
              </div>
              <div className="space-y-2">
                <select value={escLevel} onChange={e => setEscLevel(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">Escalate to…</option>{[2, 3, 4].filter(l => l > (a.level ?? 1)).map(l => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select>
                <input value={escReason} onChange={e => setEscReason(e.target.value)} placeholder="Reason (required)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <button disabled={!escLevel || !escReason.trim() || busy !== ''} onClick={() => run('esc', 'escalate', { level: Number(escLevel), reason: escReason })} className="flex w-full items-center justify-center gap-2 rounded-lg bg-orange-600 py-2 text-sm font-bold text-white disabled:opacity-40"><ArrowUpCircle size={14} />{busy === 'esc' ? 'Saving…' : 'Escalate'}</button>
              </div>
            </div>}
            {a.assignments.length > 0 && <div className="mt-3 border-t border-slate-100 pt-2"><p className="text-[11px] font-bold text-slate-500">Assignment history</p>{a.assignments.map(x => <p key={x.id} className="text-xs text-slate-600">{kigali(x.createdAt)} · {fullName(x.officer)} assigned by {fullName(x.by)}{x.note ? ` — ${x.note}` : ''}</p>)}</div>}
            {a.escalations.length > 0 && <div className="mt-2 border-t border-slate-100 pt-2"><p className="text-[11px] font-bold text-slate-500">Escalation history</p>{a.escalations.map(x => <p key={x.id} className="text-xs text-slate-600">{kigali(x.createdAt)} · {LEVEL_LABEL[x.level]} · {x.automatic ? 'automatic' : fullName(x.by)} — {x.reason}</p>)}</div>}
          </section>

          {respond && <section className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Response</p>
            {a.status !== 'RESOLVED' ? <>
              <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={2000} rows={3} placeholder="Who was contacted, what was agreed, outcome… (required to resolve)" className="mt-2 w-full rounded-lg border border-slate-300 p-3 text-sm outline-none focus:border-[#00806A]" />
              <p className="mb-3 text-[11px] text-slate-500">Notes are recorded permanently in the audit trail.</p>
              {error && <p className="mb-2 rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-700">{error}</p>}
              <div className="grid gap-2 md:grid-cols-4">
                {a.status === 'ACTIVE' && <button onClick={() => run('ack', 'acknowledge', { note })} disabled={busy !== ''} className="flex items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 text-sm font-bold text-white disabled:opacity-50"><CheckCircle size={14} />{busy === 'ack' ? 'Saving…' : 'Acknowledge'}</button>}
                <button onClick={() => run('note', 'note', { note })} disabled={busy !== '' || !note.trim()} className="rounded-lg border border-slate-300 py-2.5 text-sm font-bold text-slate-800 disabled:opacity-40">Add note</button>
                {a.status === 'ACKNOWLEDGED' && !confirmResolve && <button onClick={() => setConfirmResolve(true)} disabled={!note.trim()} className="flex items-center justify-center gap-2 rounded-lg bg-emerald-600 py-2.5 text-sm font-bold text-white disabled:opacity-40"><CheckCircle size={14} />Resolve</button>}
                {confirmResolve && <button onClick={() => run('resolve', 'resolve', { note })} disabled={busy !== ''} className="rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy === 'resolve' ? 'Saving…' : 'Confirm: close incident'}</button>}
                <a href="tel:112" className="flex items-center justify-center gap-2 rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white"><Phone size={14} />Call 112</a>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">Nothing is dialled automatically. A person must tap Call. Escalation never closes an incident.</p>
            </> : <p className="mt-2 text-sm text-emerald-700">This incident is resolved.</p>}
          </section>}

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">Activity timeline</p>
            {a.events.length === 0 ? <p className="text-sm text-slate-500">No recorded activity yet.</p> : <ol className="space-y-3">{a.events.map(ev => {
              let n = ''; try { const j = ev.afterJson ? JSON.parse(ev.afterJson) : {}; n = j.note || j.reason || ''; } catch { /* not JSON */ }
              return <li key={ev.id} className="border-l-2 border-slate-300 pl-3"><p className="text-sm font-bold text-slate-900">{ev.action.replaceAll('_', ' ')}</p><p className="text-[11px] text-slate-500"><Clock size={10} className="mr-1 inline" />{ev.actor ? `${fullName(ev.actor)}${ev.actor.role ? ` (${ev.actor.role})` : ''}` : 'System'} · {kigali(ev.createdAt)}</p>{n && <p className="mt-1 text-sm text-slate-700">{n}</p>}</li>;
            })}</ol>}
          </section>
        </div>}
      </aside>
    </div>
  );
}
