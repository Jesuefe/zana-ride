'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api/client';

export type Me = { userId: string; role: 'AGENT' | 'SUPERVISOR' | 'MANAGER' };
export type TeamMember = { userId: string; name: string; supportRole: string; active: boolean; openCases: number };
type Detail = {
  escalationLevel: number; escalationName: string; tags: string[]; reopenCount: number;
  csat: { score: number; comment?: string | null } | null;
  sla: { frtDueAt: string; resolveDueAt: string; frtState: string; resolveState: string; waitingSince?: string | null };
  escalations: { id: string; level: number; reason: string; automatic: boolean; createdAt: string; by: string; to?: string | null }[];
  timeline: { id: string; action: string; at: string; by: string }[];
};
const stateStyle: Record<string, string> = { MET: 'bg-emerald-100 text-emerald-700', OK: 'bg-slate-100 text-slate-700', DUE_SOON: 'bg-amber-100 text-amber-800', BREACHED: 'bg-red-100 text-red-700' };
const stateLabel: Record<string, string> = { MET: 'Met', OK: 'On track', DUE_SOON: 'Due soon', BREACHED: 'Missed' };
export const slaChip = (s?: string) => s && s !== 'OK' && s !== 'MET' ? <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${stateStyle[s]}`}>{s === 'BREACHED' ? 'SLA missed' : 'SLA due soon'}</span> : null;
export const levelChip = (n?: number) => n ? <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${n >= 2 ? 'bg-red-600 text-white' : 'bg-orange-100 text-orange-800'}`}>{n >= 2 ? 'Management' : 'Supervisor'}</span> : null;
const when = (d: string) => new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ACTION: Record<string, string> = { SUPPORT_ESCALATED: 'Escalated', SUPPORT_DEESCALATED: 'Escalation lowered', SUPPORT_ASSIGNED: 'Assigned', SUPPORT_REASSIGNED: 'Reassigned', SUPPORT_TAGS_CHANGED: 'Labels changed' };
const field = 'w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs';

export default function CrmPanel({ chatId, done, me, team, refreshKey, onChanged }: { chatId: string; done: boolean; me: Me | null; team: TeamMember[]; refreshKey: string; onChanged: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [form, setForm] = useState<'' | 'escalate' | 'lower'>('');
  const [level, setLevel] = useState('1'); const [reason, setReason] = useState(''); const [to, setTo] = useState('');
  const [tag, setTag] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get<Detail>(`/admin/support/crm/${chatId}`).then(setD).catch(() => setErr('Could not load case details.')), [chatId]);
  useEffect(() => { setD(null); setForm(''); setErr(''); void load(); }, [load, refreshKey]);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); setForm(''); setReason(''); setTo(''); await load(); onChanged(); } catch (e: any) { setErr(e?.message && e.message.length < 200 ? e.message : 'That did not work.'); } setBusy(false); };
  if (!d) return <p className="p-4 text-xs text-slate-400">{err || 'Loading case…'}</p>;
  const supervisor = me?.role !== 'AGENT';
  const canLower = d.escalationLevel >= 2 ? me?.role === 'MANAGER' : supervisor && d.escalationLevel === 1;
  const maxLevel = me?.role === 'AGENT' ? 1 : 2;
  const setTags = (tags: string[]) => run(() => api.patch(`/admin/support/crm/${chatId}/tags`, { tags }));
  return (
    <div className="border-t border-slate-100 p-4 text-xs">
      <h4 className="mb-2 font-bold text-slate-900">Case</h4>
      <div className="mb-2 grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">First reply by</p><p className="font-semibold">{when(d.sla.frtDueAt)}</p><span className={`rounded-full px-1.5 text-[10px] font-bold ${stateStyle[d.sla.frtState]}`}>{stateLabel[d.sla.frtState]}</span></div>
        <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Resolve by</p><p className="font-semibold">{when(d.sla.resolveDueAt)}</p><span className={`rounded-full px-1.5 text-[10px] font-bold ${stateStyle[d.sla.resolveState]}`}>{stateLabel[d.sla.resolveState]}</span></div>
      </div>
      {d.sla.waitingSince && !done && <p className="mb-2 rounded-lg bg-red-50 p-2 text-red-700">Customer waiting since {when(d.sla.waitingSince)}</p>}
      <div className="mb-2 flex items-center justify-between"><span className="text-slate-500">Escalation</span><span className="font-bold">{d.escalationLevel ? d.escalationName : 'None'}</span></div>
      {!done && <div className="mb-2 flex gap-2">
        {d.escalationLevel < maxLevel && <button onClick={() => { setForm(form === 'escalate' ? '' : 'escalate'); setLevel(String(Math.max(1, d.escalationLevel + 1))); }} className="rounded-lg border border-orange-300 px-2.5 py-1.5 font-bold text-orange-700">Escalate</button>}
        {canLower && <button onClick={() => setForm(form === 'lower' ? '' : 'lower')} className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold text-slate-700">Lower</button>}
      </div>}
      {form === 'escalate' && <div className="mb-3 space-y-2 rounded-lg border border-orange-200 bg-orange-50 p-2">
        <select value={level} onChange={e => setLevel(e.target.value)} className={field}><option value="1" disabled={d.escalationLevel >= 1}>Level 1 · Supervisor</option>{maxLevel >= 2 && <option value="2">Level 2 · Management</option>}</select>
        <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={1000} placeholder="Why is this being escalated? (required)" className={field} />
        {supervisor && <select value={to} onChange={e => setTo(e.target.value)} className={field}><option value="">Leave with current owner</option>{team.filter(t => t.active).map(t => <option key={t.userId} value={t.userId}>{t.name} · {t.supportRole.toLowerCase()}</option>)}</select>}
        <button disabled={busy || reason.trim().length < 3} onClick={() => run(() => api.post(`/admin/support/crm/${chatId}/escalate`, { level: Number(level), reason, toStaffId: to || undefined }))} className="w-full rounded-lg bg-orange-600 py-1.5 font-bold text-white disabled:opacity-40">Escalate now</button></div>}
      {form === 'lower' && <div className="mb-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2"><textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="What was done? (required)" className={field} /><button disabled={busy || reason.trim().length < 3} onClick={() => run(() => api.post(`/admin/support/crm/${chatId}/deescalate`, { note: reason }))} className="w-full rounded-lg bg-slate-800 py-1.5 font-bold text-white disabled:opacity-40">Lower escalation</button></div>}
      {d.escalations.length > 0 && <ul className="mb-3 space-y-1">{d.escalations.map(e => <li key={e.id} className="rounded bg-slate-50 p-1.5"><b>{e.level === 0 ? 'Lowered' : e.level >= 2 ? 'Management' : 'Supervisor'}</b> · {e.automatic ? 'automatic' : e.by} · {when(e.createdAt)}<br /><span className="text-slate-600">{e.reason}</span>{e.to && <><br /><span className="text-slate-500">Handed to {e.to}</span></>}</li>)}</ul>}
      {supervisor && !done && <div className="mb-3"><p className="mb-1 text-slate-500">Assign to</p><select value="" onChange={e => e.target.value && run(() => api.post(`/admin/support/crm/${chatId}/assign`, { staffId: e.target.value }))} className={field}><option value="">Choose a team member…</option>{team.filter(t => t.active).map(t => <option key={t.userId} value={t.userId}>{t.name} · {t.openCases} open</option>)}</select></div>}
      <div className="mb-3"><p className="mb-1 text-slate-500">Labels</p><div className="flex flex-wrap gap-1">{d.tags.map(t => <span key={t} className="flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">{t}<button aria-label={`Remove ${t}`} onClick={() => setTags(d.tags.filter(x => x !== t))}>×</button></span>)}</div>
        <input value={tag} onChange={e => setTag(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && tag.trim()) { setTags([...d.tags, tag.trim()]); setTag(''); } }} placeholder="Add a label, press Enter" className={field + ' mt-1'} /></div>
      {d.csat && <div className="mb-3 rounded-lg bg-emerald-50 p-2 text-emerald-900"><b>Customer rating: {d.csat.score}/5</b>{d.csat.comment && <p className="mt-0.5">{d.csat.comment}</p>}</div>}
      {d.reopenCount > 0 && <p className="mb-2 text-slate-500">Reopened {d.reopenCount} time{d.reopenCount > 1 ? 's' : ''}</p>}
      {err && <p className="mb-2 rounded bg-red-50 p-2 text-red-700">{err}</p>}
      {d.timeline.length > 0 && <details><summary className="cursor-pointer font-semibold text-slate-700">History ({d.timeline.length})</summary><ul className="mt-1 space-y-1">{d.timeline.map(t => <li key={t.id} className="text-slate-600">{when(t.at)} · {ACTION[t.action] ?? t.action.replaceAll('_', ' ').toLowerCase()} · {t.by}</li>)}</ul></details>}
    </div>
  );
}
