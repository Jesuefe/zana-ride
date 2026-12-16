'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '../../../lib/api/client';
import { RESULT_LABEL, statusChip } from '../../../components/support/RequestsPanel';

const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const say = (e: any) => { const m = String(e?.message ?? ''); const map: Record<string, string> = { ALREADY_TAKEN: 'Someone else just took this one.', NOTE_REQUIRED: 'Write what you found (at least 5 characters).', INVALID_RESULT: 'Choose an outcome.', NOT_ANSWERED_YET: 'Wait for the team to answer first.', REQUEST_CLOSED: 'This request is closed.', CHANGED_MEANWHILE: 'This was just updated. Refresh and look again.' }; return map[m] ?? (m && m.length < 160 ? m : 'That did not work.'); };
const row = (k: string, v: any) => v == null || v === '' ? null : <p key={k} className="flex justify-between gap-3 text-xs"><span className="text-slate-500">{k}</span><span className="text-right font-semibold text-slate-800">{String(v)}</span></p>;
const person = (p: any) => p ? [p.firstName, p.lastName].filter(Boolean).join(' ') + (p.phone ? ` · ${p.phone}` : '') + (p.email ? ` · ${p.email}` : '') : null;

function Context({ c }: { c: any }) {
  if (!c) return <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">The receiving team sees the full ride or order here.</p>;
  const l = c.link;
  return <div className="space-y-1 rounded-lg bg-slate-50 p-3">
    <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">Case details</p>
    {row('Customer', person(c.customer))}
    {l && <>
      {row('Type', c.linkType?.toLowerCase())}{row('Status', l.status?.replaceAll('_', ' ').toLowerCase())}
      {row('Pickup', l.pickupAddress)}{row('Dropoff', l.dropoffAddress ?? l.destinationAddress)}
      {row('Total', l.total != null ? `${l.total.toLocaleString()} RWF` : l.finalFare != null ? `${l.finalFare.toLocaleString()} RWF` : l.estimatedFare != null ? `${l.estimatedFare.toLocaleString()} RWF` : l.fee != null ? `${l.fee.toLocaleString()} RWF` : null)}
      {row('Payment', l.paymentMethod)}{row('Merchant', l.merchant?.businessName)}
      {row('Rider / driver', person(l.driver?.user))}
      {Array.isArray(l.items) && l.items.length > 0 && row('Items', l.items.map((i: any) => `${i.product?.name} ×${i.quantity}`).join(', '))}
      {row('Cancel reason', l.cancelReason)}{row('Placed', when(l.createdAt ?? l.requestedAt))}
      {c.linkType === 'ORDER' && l.deliveryId && row('Delivery', l.deliveryId)}
    </>}
    {!l && <p className="text-xs text-slate-500">Support did not link a ride or order.</p>}
  </div>;
}

function Detail({ id, me, onChanged }: { id: string; me: any; onChanged: () => void }) {
  const [d, setD] = useState<any>(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('FIXED'); const [note, setNote] = useState('');
  const load = useCallback(() => api.get<any>(`/admin/team-requests/${id}`).then(setD).catch(() => setErr('Could not open this request.')), [id]);
  useEffect(() => { setD(null); setErr(''); void load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  const run = async (fn: () => Promise<unknown>, after?: () => void) => { setBusy(true); setErr(''); try { await fn(); after?.(); await load(); onChanged(); } catch (e) { setErr(say(e)); } setBusy(false); };
  if (!d) return <p className="p-6 text-sm text-slate-500">{err || 'Loading…'}</p>;
  const closed = d.status === 'CLOSED';
  return <div className="space-y-3 p-4">
    <div><div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-black text-slate-900">{d.subject}</h2>{statusChip(d)}</div>
      <p className="text-xs text-slate-500">To {d.teamLabel} · {d.priority.toLowerCase()} priority · from {d.createdByName} · {when(d.createdAt)} · answer due {when(d.dueAt)}</p>
      {d.claimedByName && <p className="text-xs text-slate-500">Taken by {d.claimedByName}</p>}</div>
    <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-800">{d.details}</p>
    <Context c={d.context} />
    {d.status === 'ANSWERED' || d.status === 'CLOSED' ? <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"><b>{RESULT_LABEL[d.resultType] ?? d.resultType}.</b> {d.resultNote}<p className="mt-1 text-xs text-emerald-700">By {d.answeredByName} · {when(d.answeredAt)}</p></div> : null}
    <div className="space-y-1.5">{d.messages.map((m: any) => <div key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.side === 'TEAM' ? 'bg-sky-50' : 'ml-auto bg-amber-50'}`}><p className="text-[10px] font-bold text-slate-500">{m.authorName} · {m.side === 'TEAM' ? d.teamLabel : 'Support'} · {when(m.createdAt)}</p><p className="whitespace-pre-wrap">{m.body}</p></div>)}</div>
    {!closed && <div className="flex gap-2"><input value={msg} onChange={e => setMsg(e.target.value)} placeholder="Write a message" className={field} onKeyDown={e => { if (e.key === 'Enter' && msg.trim()) run(() => api.post(`/admin/team-requests/${id}/messages`, { body: msg }), () => setMsg('')); }} />
      <button disabled={busy || !msg.trim()} onClick={() => run(() => api.post(`/admin/team-requests/${id}/messages`, { body: msg }), () => setMsg(''))} className="rounded-lg bg-slate-900 px-4 text-sm font-bold text-white disabled:opacity-40">Send</button></div>}
    {d.canWork && d.status === 'OPEN' && <button disabled={busy} onClick={() => run(() => api.patch(`/admin/team-requests/${id}/claim`, {}))} className="rounded-lg bg-[#00806A] px-4 py-2 text-sm font-bold text-white">I'll take this</button>}
    {d.canWork && ['OPEN', 'CLAIMED'].includes(d.status) && <div className="space-y-2 rounded-lg border border-slate-200 p-3"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Send the answer back to support</p>
      <select value={result} onChange={e => setResult(e.target.value)} className={field}>{Object.entries(RESULT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="What did you find, and what did you do? Support will explain it to the customer." className={field} />
      <p className="text-[11px] text-slate-500">Need to change an order or reassign a rider? Use the Fix button on the Orders or Deliveries page first, then answer here.</p>
      <button disabled={busy || note.trim().length < 5} onClick={() => run(() => api.patch(`/admin/team-requests/${id}/answer`, { resultType: result, note }), () => setNote(''))} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">Send answer</button></div>}
    {d.canRaise && d.status === 'ANSWERED' && <button disabled={busy} onClick={() => run(() => api.patch(`/admin/team-requests/${id}/close`, {}))} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white">Customer told, close this request</button>}
    {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
  </div>;
}

function Inner() {
  const params = useSearchParams();
  const [me, setMe] = useState<any>(null);
  const [scope, setScope] = useState<'team' | 'raised'>('team');
  const [status, setStatus] = useState<'ACTIVE' | 'ALL'>('ACTIVE');
  const [rows, setRows] = useState<any[] | null>(null);
  const [sel, setSel] = useState<string | null>(params.get('id'));
  const [muted, setMuted] = useState(false);
  useEffect(() => { try { setMuted(localStorage.getItem('zana-requests-mute') === '1'); } catch {} api.get<any>('/admin/team-requests/me').then(m => { setMe(m); if (!m.team && !m.admin && !m.safety) setScope('raised'); }).catch(() => {}); }, []);
  const load = useCallback(() => api.get<any[]>(`/admin/team-requests?scope=${scope}&status=${status === 'ALL' ? 'ALL' : ''}`).then(setRows).catch(() => setRows([])), [scope, status]);
  useEffect(() => { setRows(null); void load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  const hasTeam = me && (me.team || me.admin || me.safety); const hasSupport = me && me.support;
  const tab = (k: 'team' | 'raised', l: string) => <button onClick={() => { setScope(k); setSel(null); }} className={`rounded-lg px-3 py-1.5 text-sm font-bold ${scope === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{l}</button>;
  return <>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div><h1 className="text-xl font-black text-slate-900">Team requests</h1><p className="text-sm text-slate-500">Support asks a team to look into a case. The team answers support, and support tells the customer.</p></div>
      <button onClick={() => { const v = !muted; setMuted(v); try { localStorage.setItem('zana-requests-mute', v ? '1' : '0'); } catch {} }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-600">{muted ? 'Beep off' : 'Beep on'}</button>
    </div>
    <div className="mb-3 flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
      {hasTeam && tab('team', 'For my team')}{hasSupport && tab('raised', 'Raised by support')}
      <span className="mx-1 h-5 w-px bg-slate-200" />
      {(['ACTIVE', 'ALL'] as const).map(k => <button key={k} onClick={() => setStatus(k)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${status === k ? 'bg-[#E3F5F1] text-[#00806A]' : 'text-slate-500'}`}>{k === 'ACTIVE' ? 'Active' : 'Including closed'}</button>)}
    </div>
    <div className="grid gap-4 lg:grid-cols-5">
      <div className="space-y-2 lg:col-span-2">{!rows ? <p className="p-6 text-center text-sm text-slate-500">Loading…</p> : rows.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Nothing waiting here.</p> : rows.map(r => <button key={r.id} onClick={() => setSel(r.id)} className={`block w-full rounded-xl border bg-white p-3 text-left ${sel === r.id ? 'border-[#00806A] ring-1 ring-[#00806A]' : 'border-slate-200 hover:bg-slate-50'}`}>
        <div className="flex items-start justify-between gap-2"><p className="text-sm font-bold text-slate-900">{r.subject}</p>{statusChip(r)}</div>
        <p className="mt-0.5 text-xs text-slate-500">{r.teamLabel} · {r.priority.toLowerCase()} · {when(r.createdAt)}</p></button>)}</div>
      <div className="rounded-xl border border-slate-200 bg-white lg:col-span-3">{sel ? <Detail id={sel} me={me} onChanged={load} /> : <p className="p-10 text-center text-sm text-slate-500">Pick a request to open it.</p>}</div>
    </div>
  </>;
}

export default function RequestsPage() { return <Suspense fallback={null}><Inner /></Suspense>; }
