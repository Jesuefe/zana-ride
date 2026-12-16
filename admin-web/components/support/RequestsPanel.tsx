'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '../../lib/api/client';

export const TEAM_OPTIONS = [['OPERATIONS', 'Operations'], ['DRIVER_OPERATIONS', 'Driver operations'], ['MERCHANT_OPERATIONS', 'Merchant operations'], ['FINANCE', 'Finance'], ['SAFETY', 'Safety']];
export const RESULT_LABEL: Record<string, string> = { FIXED: 'Fixed', NO_FAULT_FOUND: 'No fault found', DRIVER_AT_FAULT: 'Driver at fault', CUSTOMER_AT_FAULT: 'Customer at fault', MERCHANT_AT_FAULT: 'Merchant at fault', REFUND_RECOMMENDED: 'Refund recommended', NEEDS_MORE_INFO: 'Needs more info' };
const STATUS_STYLE: Record<string, string> = { OPEN: 'bg-amber-100 text-amber-800', CLAIMED: 'bg-sky-100 text-sky-800', ANSWERED: 'bg-emerald-100 text-emerald-800', CLOSED: 'bg-slate-100 text-slate-600' };
const STATUS_TEXT: Record<string, string> = { OPEN: 'Waiting for the team', CLAIMED: 'Being looked at', ANSWERED: 'Answered', CLOSED: 'Closed' };
export const statusChip = (r: { status: string; overdue?: boolean }) => <span className="inline-flex gap-1"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLE[r.status]}`}>{STATUS_TEXT[r.status] ?? r.status}</span>{r.overdue && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">Late</span>}</span>;
const field = 'w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs';
const say = (e: any) => { const m = String(e?.message ?? ''); const map: Record<string, string> = { SUBJECT_REQUIRED: 'Add a short subject.', DETAILS_REQUIRED: 'Explain what you need checked.', INVALID_TEAM: 'Choose a team.' }; return map[m] ?? (m && m.length < 160 ? m : 'That did not work.'); };

export default function RequestsPanel({ chatId, done }: { chatId: string; done: boolean }) {
  const [rows, setRows] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<any[]>([]);
  const [f, setF] = useState({ team: 'OPERATIONS', priority: 'NORMAL', link: '', subject: '', details: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const load = useCallback(() => api.get<any[]>(`/admin/team-requests/chat/${chatId}`).then(setRows).catch(() => setRows([])), [chatId]);
  useEffect(() => { setOpen(false); setErr(''); void load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (open) api.get<any[]>(`/admin/team-requests/chat/${chatId}/linkable`).then(setLinks).catch(() => setLinks([])); }, [open, chatId]);
  const send = async () => {
    setBusy(true); setErr('');
    try {
      const [linkType, linkId] = f.link ? f.link.split(':') : [undefined, undefined];
      await api.post(`/admin/team-requests/chat/${chatId}`, { team: f.team, priority: f.priority, subject: f.subject, details: f.details, linkType, linkId });
      setOpen(false); setF({ ...f, subject: '', details: '', link: '' }); await load();
    } catch (e) { setErr(say(e)); }
    setBusy(false);
  };
  const close = async (id: string) => { await api.patch(`/admin/team-requests/${id}/close`, {}).catch(() => {}); await load(); };
  return (
    <div className="border-t border-slate-100 p-4 text-xs">
      <div className="mb-2 flex items-center justify-between"><h4 className="font-bold text-slate-900">Ask another team</h4>
        {!done && <button onClick={() => setOpen(!open)} className="rounded-lg border border-slate-300 px-2.5 py-1 font-bold text-slate-700">{open ? 'Cancel' : 'New request'}</button>}</div>
      {open && <div className="mb-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
        <div className="grid grid-cols-2 gap-2">
          <select value={f.team} onChange={e => setF({ ...f, team: e.target.value })} className={field}>{TEAM_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })} className={field}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select>
        </div>
        <select value={f.link} onChange={e => setF({ ...f, link: e.target.value })} className={field}>
          <option value="">What is this about? (optional)</option>
          {links.map(l => <option key={l.type + l.id} value={`${l.type}:${l.id}`}>{l.label} · {String(l.status).replaceAll('_', ' ').toLowerCase()}</option>)}
        </select>
        <input value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} maxLength={120} placeholder="Subject, for example: Rider went offline" className={field} />
        <textarea value={f.details} onChange={e => setF({ ...f, details: e.target.value })} rows={3} maxLength={2000} placeholder="What does the customer say, and what should the team check?" className={field} />
        {err && <p className="rounded bg-red-50 p-1.5 text-red-700">{err}</p>}
        <button disabled={busy || f.subject.trim().length < 3 || f.details.trim().length < 5} onClick={send} className="w-full rounded-lg bg-slate-900 py-1.5 font-bold text-white disabled:opacity-40">Send to team</button>
        <p className="text-[10px] text-slate-500">The customer only sees that their case was escalated.</p></div>}
      {rows.length === 0 ? <p className="text-slate-500">No requests for this conversation.</p> : <ul className="space-y-2">{rows.map(r => <li key={r.id} className="rounded-lg bg-slate-50 p-2">
        <div className="flex items-start justify-between gap-2"><p className="font-semibold text-slate-800">{r.teamLabel}: {r.subject}</p>{statusChip(r)}</div>
        {r.status === 'ANSWERED' && <div className="mt-1 rounded bg-emerald-50 p-1.5 text-emerald-900"><b>{RESULT_LABEL[r.resultType] ?? r.resultType}.</b> {r.resultNote}
          <div className="mt-1.5 flex gap-2"><button onClick={() => close(r.id)} className="rounded bg-emerald-700 px-2 py-1 font-bold text-white">Customer told, close it</button><Link href={`/dashboard/requests?id=${r.id}`} className="rounded border border-emerald-300 px-2 py-1 font-bold">Reply to team</Link></div></div>}
        {r.status !== 'ANSWERED' && <Link href={`/dashboard/requests?id=${r.id}`} className="mt-1 inline-block font-semibold text-[#00806A]">Open thread</Link>}
      </li>)}</ul>}
    </div>
  );
}
