'use client';

import { useCallback, useEffect, useState } from 'react';
import { Search, Download } from 'lucide-react';
import { api, fetchBlobUrl } from '../../lib/api/client';
import IncidentTable from './IncidentTable';
import { Box, Empty, Label, Pager, Tabs, btn, errMsg, inputCls } from './ui';
import { AuditRow, Contact, Investigation, Level, Officer, Page, SosAlert, TripReport, fmtDuration, fullName, kigali } from './types';

// ---------- history (search, filters, server paging) ----------
export function History({ now, tick, onOpen, level, setError }: { now: number; tick: number; onOpen: (a: SosAlert) => void; level: Level; setError: (s: string) => void }) {
  const [data, setData] = useState<Page<SosAlert> | null>(null);
  const [q, setQ] = useState(''); const [status, setStatus] = useState('ALL'); const [role, setRole] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [lvl, setLvl] = useState(''); const [officer, setOfficer] = useState(''); const [page, setPage] = useState(1);
  const [officers, setOfficers] = useState<Officer[]>([]);
  useEffect(() => { if (level !== 'OFFICER') api.get<Officer[]>('/safety/officers').then(setOfficers).catch(() => setOfficers([])); }, [level]);
  useEffect(() => { setPage(1); }, [q, status, role, from, to, lvl, officer]);
  useEffect(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (status !== 'ALL') p.set('status', status); if (role) p.set('role', role); if (q.trim()) p.set('q', q.trim()); if (lvl) p.set('level', lvl);
    if (officer === 'NONE') p.set('unassigned', '1'); else if (officer) p.set('assignedTo', officer);
    if (from) p.set('from', new Date(from + 'T00:00:00+02:00').toISOString()); if (to) p.set('to', new Date(to + 'T23:59:59+02:00').toISOString());
    const t = setTimeout(() => { api.get<Page<SosAlert>>(`/safety/incidents?${p}`).then(setData).catch(() => setError('Could not load incident history.')); }, 250);
    return () => clearTimeout(t);
  }, [page, status, role, q, from, to, lvl, officer, tick, setError]);
  return <div>
    <div className="mb-3 grid gap-2 md:grid-cols-4">
      <div className="relative md:col-span-2"><Search size={14} className="absolute left-3 top-3 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search incident ID, name, phone, trip ID" className={inputCls + ' pl-9'} /></div>
      <select value={status} onChange={e => setStatus(e.target.value)} className={inputCls}><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="ACKNOWLEDGED">Acknowledged</option><option value="RESOLVED">Resolved</option></select>
      <select value={lvl} onChange={e => setLvl(e.target.value)} className={inputCls}><option value="">All levels</option><option value="1">L1 Standard</option><option value="2">L2 High</option><option value="3">L3 Critical</option><option value="4">L4 Management</option></select>
      <select value={role} onChange={e => setRole(e.target.value)} className={inputCls}><option value="">Passenger and driver</option><option value="CUSTOMER">Passenger SOS</option><option value="DRIVER">Driver SOS</option></select>
      {level !== 'OFFICER' && <select value={officer} onChange={e => setOfficer(e.target.value)} className={inputCls}><option value="">Any officer</option><option value="NONE">Unassigned</option>{officers.map(o => <option key={o.id} value={o.userId}>{fullName(o)}</option>)}</select>}
      <input type="date" value={from} onChange={e => setFrom(e.target.value)} aria-label="From" className={inputCls} /><input type="date" value={to} onChange={e => setTo(e.target.value)} aria-label="To" className={inputCls} />
    </div>
    {!data ? <Empty text="Loading…" /> : data.items.length === 0 ? <Empty text="No incidents match these filters." /> : <><IncidentTable rows={data.items} now={now} onOpen={onOpen} /><Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} /></>}
  </div>;
}

// ---------- reports ----------
export function Reports({ level, tick, setError }: { level: Level; tick: number; setError: (s: string) => void }) {
  const [items, setItems] = useState<TripReport[] | null>(null);
  const [f, setF] = useState<'OPEN' | 'RESOLVED' | 'ALL'>('OPEN');
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [busy, setBusy] = useState('');
  const [draft, setDraft] = useState<Record<string, { notes?: string; reason?: string }>>({});
  const write = level === 'ADMIN' || level === 'MANAGER';
  const load = useCallback(() => api.get<any[]>(`/safety/reports?status=${f}`).then(setItems as any).catch(() => setError('Could not load reports.')), [f, setError]);
  useEffect(() => { void load(); }, [load, tick]);
  useEffect(() => { if (write) api.get<Officer[]>('/safety/officers').then(r => setOfficers(r.filter(o => o.active))).catch(() => {}); }, [write]);
  const patch = async (id: string, body: object) => { setBusy(id); try { await api.patch(`/safety/reports/${id}`, body); await load(); } catch (e) { setError(errMsg(e, 'Could not save the report.')); } finally { setBusy(''); } };
  return <div className="space-y-3">
    <Tabs items={[['OPEN', 'Open'], ['RESOLVED', 'Resolved'], ['ALL', 'All']]} value={f} onChange={setF} />
    {!items ? <Empty text="Loading…" /> : items.length === 0 ? <Empty text="No reports in this view." /> : items.map(r => (
      <Box key={r.id} className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-black uppercase text-slate-900">{r.reason.replaceAll('_', ' ')}</p><p className="text-xs text-slate-500">{kigali(r.createdAt)}</p></div><div className="flex gap-1">{r.severity && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">{r.severity}</span>}<span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.status === 'OPEN' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>{r.status}</span></div></div>
        <div><Label>Customer-facing report</Label><p className="mt-1 text-sm text-slate-700">{r.details || 'No additional details supplied.'}</p></div>
        <div className="grid gap-3 text-xs md:grid-cols-3"><div><p className="text-slate-500">Reporter</p><p className="font-semibold">{fullName(r.reporter)}</p><p className="text-slate-500">{r.reporter.phone}</p></div><div><p className="text-slate-500">Customer</p><p className="font-semibold">{fullName(r.trip.customer)}</p><p className="text-slate-500">{r.trip.customer.phone}</p></div><div><p className="text-slate-500">Driver</p><p className="font-semibold">{r.trip.driver ? fullName(r.trip.driver.user) : 'Not assigned'}</p><p className="text-slate-500">{r.trip.driver?.user.phone ?? '—'}</p></div></div>
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{r.trip.pickupAddress} → {r.trip.destinationAddress}</p>
        <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3"><Label>Internal only. Never shown to customers.</Label>
          {write && r.status === 'OPEN' ? <div className="mt-2 grid gap-2 md:grid-cols-3">
            <select defaultValue={r.severity ?? ''} onChange={e => patch(r.id, { severity: e.target.value })} className={inputCls}><option value="">Severity…</option>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(s => <option key={s}>{s}</option>)}</select>
            <input defaultValue={r.category ?? ''} onBlur={e => e.target.value !== (r.category ?? '') && patch(r.id, { category: e.target.value })} placeholder="Category (harassment, accident…)" className={inputCls} />
            <select defaultValue={r.assignee?.id ?? ''} onChange={e => patch(r.id, { assignedToId: e.target.value })} className={inputCls}><option value="">Assign officer…</option>{officers.map(o => <option key={o.id} value={o.userId}>{fullName(o)}</option>)}</select>
            <textarea defaultValue={r.internalNotes ?? ''} onChange={e => setDraft(d => ({ ...d, [r.id]: { ...d[r.id], notes: e.target.value } }))} rows={2} placeholder="Internal notes" className={inputCls + ' md:col-span-3'} />
            <button disabled={busy === r.id || draft[r.id]?.notes === undefined} onClick={() => patch(r.id, { internalNotes: draft[r.id]?.notes })} className={btn('ghost')}>Save notes</button>
            <input onChange={e => setDraft(d => ({ ...d, [r.id]: { ...d[r.id], reason: e.target.value } }))} placeholder="Resolution reason (required)" className={inputCls + ' md:col-span-1'} />
            <button disabled={busy === r.id || !draft[r.id]?.reason?.trim()} onClick={() => patch(r.id, { resolve: true, resolutionReason: draft[r.id]?.reason })} className={btn('green')}>Resolve report</button>
          </div> : <div className="mt-1 space-y-1 text-xs text-slate-700"><p>Category: {r.category || '—'} · Severity: {r.severity || '—'} · Officer: {r.assignee ? fullName(r.assignee) : '—'}</p><p>Notes: {r.internalNotes || '—'}</p>{r.resolutionReason && <p>Resolution: {r.resolutionReason}</p>}</div>}
        </div>
      </Box>))}
  </div>;
}

// ---------- investigations ----------
const INV = [['NOT_STARTED', 'Not started'], ['UNDER_INVESTIGATION', 'Under investigation'], ['AWAITING_INFORMATION', 'Awaiting information'], ['COMPLETED', 'Completed'], ['CLOSED', 'Closed']] as const;
export function Investigations({ level, setError }: { level: Level; setError: (s: string) => void }) {
  const [list, setList] = useState<Investigation[] | null>(null); const [f, setF] = useState('ALL');
  const [open, setOpen] = useState<Investigation | null>(null); const [title, setTitle] = useState(''); const [sosId, setSosId] = useState(''); const [officers, setOfficers] = useState<Officer[]>([]);
  const [entry, setEntry] = useState(''); const [kind, setKind] = useState('NOTE'); const [url, setUrl] = useState(''); const [outcome, setOutcome] = useState('');
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const write = level === 'ADMIN' || level === 'MANAGER'; const canNote = level !== 'AUDITOR';
  const load = useCallback(() => api.get<Investigation[]>(`/safety/investigations?status=${f}`).then(setList).catch(() => setError('Could not load investigations.')), [f, setError]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (write) api.get<Officer[]>('/safety/officers').then(r => setOfficers(r.filter(o => o.active))).catch(() => {}); }, [write]);
  const show = async (id: string) => { try { setOpen(await api.get<Investigation>(`/safety/investigations/${id}`)); setOutcome(''); } catch { setError('Could not open the investigation.'); } };
  const create = async () => { try { const inv = await api.post<Investigation>('/safety/investigations', { title, sosId: sosId.trim() || undefined }); setTitle(''); setSosId(''); await load(); await show(inv.id); } catch (e) { setError(errMsg(e, 'Could not open the investigation.')); } };
  const upd = async (body: object) => { if (!open) return; try { await api.patch(`/safety/investigations/${open.id}`, body); await show(open.id); await load(); } catch (e) { setError(errMsg(e, 'Could not update.')); } };
  const pick = (f?: File) => { if (!f) { setFile(null); return; } if (f.size > 6 * 1048576) { setError('File must be under 6 MB.'); return; } if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type)) { setError('Only JPG, PNG, WebP or PDF files are accepted.'); return; } const r = new FileReader(); r.onload = () => setFile({ name: f.name, data: String(r.result) }); r.readAsDataURL(f); };
  const openFile = async (entryId: string) => { if (!open) return; try { const u = await fetchBlobUrl(`/safety/investigations/${open.id}/entries/${entryId}/file`); window.open(u, '_blank', 'noopener'); } catch (e) { setError(errMsg(e, 'Could not open the file.')); } };
  const addEntry = async () => { if (!open) return; try { await api.post(`/safety/investigations/${open.id}/entries`, { kind, body: entry, url: url || undefined, file: file?.data, fileName: file?.name }); setEntry(''); setUrl(''); setFile(null); await show(open.id); } catch (e) { setError(errMsg(e, 'Could not add the entry.')); } };
  return <div className="grid gap-4 lg:grid-cols-5">
    <div className="space-y-3 lg:col-span-2">
      <Tabs items={[['ALL', 'All'], ...INV.map(([k, l]) => [k, l] as [string, string])]} value={f} onChange={setF} />
      {write && <Box className="space-y-2 p-3"><Label>Open an investigation</Label><input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" className={inputCls} /><input value={sosId} onChange={e => setSosId(e.target.value)} placeholder="Linked SOS incident ID (optional, full ID)" className={inputCls} /><button disabled={!title.trim()} onClick={create} className={btn()}>Open investigation</button></Box>}
      {!list ? <Empty text="Loading…" /> : list.length === 0 ? <Empty text="No investigations." /> : list.map(i => <button key={i.id} onClick={() => show(i.id)} className={`w-full rounded-xl border bg-white p-3 text-left ${open?.id === i.id ? 'border-[#00806A]' : 'border-slate-200'}`}><p className="text-sm font-bold text-slate-900">{i.title}</p><p className="text-[11px] text-slate-500">{INV.find(x => x[0] === i.status)?.[1]} · {i.assignee ? fullName(i.assignee) : 'Unassigned'} · {kigali(i.updatedAt)}</p></button>)}
    </div>
    <div className="lg:col-span-3">{!open ? <Empty text="Select an investigation." /> : <Box className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2"><p className="text-lg font-black text-slate-900">{open.title}</p><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{INV.find(x => x[0] === open.status)?.[1]}</span></div>
      {open.sosId && <p className="font-mono text-[11px] text-slate-500">Linked incident {open.sosId}</p>}
      {write && open.status !== 'CLOSED' && <div className="grid gap-2 md:grid-cols-2"><select value={open.status} onChange={e => e.target.value !== 'CLOSED' && upd({ status: e.target.value })} className={inputCls}>{INV.filter(x => x[0] !== 'CLOSED').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><select value={open.assignee?.id ?? ''} onChange={e => upd({ assigneeId: e.target.value || null })} className={inputCls}><option value="">Unassigned</option>{officers.map(o => <option key={o.id} value={o.userId}>{fullName(o)}</option>)}</select>
        <div className="md:col-span-2 flex gap-2"><input value={outcome} onChange={e => setOutcome(e.target.value)} placeholder="Documented outcome (required to close)" className={inputCls} /><button disabled={!outcome.trim()} onClick={() => confirm('Close this investigation? It cannot be changed afterwards.') && upd({ status: 'CLOSED', outcome })} className={btn('red')}>Close</button></div></div>}
      {open.outcome && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><b>Outcome:</b> {open.outcome}</p>}
      <div><Label>History</Label><ol className="mt-2 space-y-2">{(open.entries ?? []).map(e => <li key={e.id} className="border-l-2 border-slate-300 pl-3"><p className="text-[11px] text-slate-500">{e.kind} · {fullName(e.author)} · {kigali(e.createdAt)}</p><p className="text-sm text-slate-800">{e.body}</p>{e.url && <a href={e.url} target="_blank" rel="noreferrer noopener" className="mr-3 text-xs font-semibold text-[#00806A] underline">Evidence link</a>}{(e as any).hasFile && <button onClick={() => openFile(e.id)} className="text-xs font-semibold text-[#00806A] underline">Open file{(e as any).fileName ? ` (${(e as any).fileName})` : ''}</button>}</li>)}</ol></div>
      {canNote && open.status !== 'CLOSED' && <div className="space-y-2 border-t border-slate-100 pt-3"><div className="flex gap-2"><select value={kind} onChange={e => setKind(e.target.value)} className={inputCls + ' max-w-[140px]'}><option value="NOTE">Note</option><option value="FINDING">Finding</option><option value="EVIDENCE">Evidence</option></select><input value={url} onChange={e => setUrl(e.target.value)} placeholder="Evidence link (optional)" className={inputCls} /></div><textarea value={entry} onChange={e => setEntry(e.target.value)} rows={2} placeholder="Add to the case file" className={inputCls} /><div className="flex items-center gap-2 text-xs text-slate-600"><input key={file?.name ?? 'none'} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => pick(e.target.files?.[0])} />{file && <span>Private file, max 6 MB. Only people on this case can open it.</span>}</div><button disabled={!entry.trim()} onClick={addEntry} className={btn()}>Add entry</button></div>}
    </Box>}</div>
  </div>;
}

// ---------- team ----------
const ROLE_LABEL: Record<string, string> = { SAFETY_ADMIN: 'Safety Administrator', SAFETY_MANAGER: 'Safety Manager', SAFETY_OFFICER: 'Safety Officer', SAFETY_AUDITOR: 'Safety Auditor' };
export function Team({ level, setError }: { level: Level; setError: (s: string) => void }) {
  const [rows, setRows] = useState<Officer[] | null>(null); const [phone, setPhone] = useState(''); const [role, setRole] = useState('SAFETY_OFFICER');
  const [hist, setHist] = useState<{ id: string; sosId: string; createdAt: string; note?: string | null }[] | null>(null);
  const admin = level === 'ADMIN';
  const load = useCallback(() => api.get<Officer[]>('/safety/officers').then(setRows).catch(() => setError('Could not load the team.')), [setError]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => { try { await api.post('/safety/officers', { phone, role }); setPhone(''); await load(); } catch (e) { setError(errMsg(e, 'Could not add this person.')); } };
  const patch = async (id: string, b: object) => { try { await api.patch(`/safety/officers/${id}`, b); await load(); } catch (e) { setError(errMsg(e, 'Could not update.')); } };
  return <div className="space-y-4">
    {admin && <Box className="grid gap-2 p-3 md:grid-cols-4"><div className="md:col-span-4"><Label>Add authorized safety personnel (must already have a Zana staff account)</Label></div><input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Staff phone number" className={inputCls} /><select value={role} onChange={e => setRole(e.target.value)} className={inputCls}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><button disabled={!phone.trim()} onClick={add} className={btn()}>Add</button></Box>}
    {!rows ? <Empty text="Loading…" /> : rows.length === 0 ? <Empty text="No safety personnel yet. Platform administrators already have full access." /> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full min-w-[640px] text-left text-sm"><thead><tr className="text-[11px] uppercase tracking-wide text-slate-500"><th className="px-4 py-3">Name</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Open incidents</th><th className="px-4 py-3">Access</th><th className="px-4 py-3" /></tr></thead><tbody>{rows.map(o => <tr key={o.id} className="border-t border-slate-100"><td className="px-4 py-3 font-semibold">{fullName(o)}</td><td className="px-4 py-3 text-xs">{admin ? <select value={o.role} onChange={e => patch(o.id, { role: e.target.value })} className="rounded border border-slate-300 px-1 py-1 text-xs">{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> : ROLE_LABEL[o.role]}</td><td className="px-4 py-3 text-xs">{o.phone}</td><td className="px-4 py-3">{o.openIncidents}</td><td className="px-4 py-3 text-xs"><span className={o.active ? 'font-bold text-emerald-700' : 'font-bold text-slate-400'}>{o.active ? (o.available ? 'Active · available' : 'Active · unavailable') : 'Deactivated'}</span></td><td className="space-x-1 px-4 py-3 text-right"><button className={btn('ghost')} onClick={async () => setHist(await api.get(`/safety/officers/${o.userId}/assignments`))}>History</button>{admin && <><button className={btn('ghost')} onClick={() => patch(o.id, { available: !o.available })}>{o.available ? 'Set away' : 'Set available'}</button><button className={btn(o.active ? 'red' : 'green')} onClick={() => patch(o.id, { active: !o.active })}>{o.active ? 'Deactivate' : 'Activate'}</button></>}</td></tr>)}</tbody></table></div>}
    {hist && <Box className="p-3"><div className="flex justify-between"><Label>Assignment history</Label><button className="text-xs text-slate-500" onClick={() => setHist(null)}>Close</button></div>{hist.length === 0 ? <p className="mt-2 text-sm text-slate-500">No assignments yet.</p> : hist.map(h => <p key={h.id} className="mt-1 text-xs text-slate-700">{kigali(h.createdAt)} · SOS-{h.sosId.slice(0, 8).toUpperCase()}{h.note ? ` — ${h.note}` : ''}</p>)}</Box>}
  </div>;
}

// ---------- contacts ----------
export function Contacts({ level, setError }: { level: Level; setError: (s: string) => void }) {
  const [rows, setRows] = useState<Contact[] | null>(null);
  const [f, setF] = useState({ name: '', phone: '', email: '', type: 'POLICE', availability: '', region: 'Rwanda' });
  const admin = level === 'ADMIN';
  const load = useCallback(() => api.get<Contact[]>('/safety/contacts').then(setRows).catch(() => setError('Could not load contacts.')), [setError]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => { try { await api.post('/safety/contacts', f); setF({ ...f, name: '', phone: '', email: '', availability: '' }); await load(); } catch (e) { setError(errMsg(e, 'Could not save the contact.')); } };
  return <div className="space-y-4">
    <Box className="max-w-xl p-5"><Label>Rwanda national emergency</Label><p className="mt-2 text-3xl font-black text-red-600">112</p><p className="mt-1 text-sm text-slate-600">Please verify with operations before relying on this number. Nothing is dialled automatically.</p><a href="tel:112" className="mt-3 inline-block rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white">Call 112</a></Box>
    {admin && <Box className="grid gap-2 p-3 md:grid-cols-3"><div className="md:col-span-3"><Label>Add emergency contact</Label></div>
      <input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Name" className={inputCls} /><input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} placeholder="Phone" className={inputCls} /><input value={f.email} onChange={e => setF({ ...f, email: e.target.value })} placeholder="Email (optional)" className={inputCls} />
      <select value={f.type} onChange={e => setF({ ...f, type: e.target.value })} className={inputCls}>{['POLICE', 'AMBULANCE', 'FIRE', 'HOSPITAL', 'INTERNAL', 'OTHER'].map(t => <option key={t}>{t}</option>)}</select><input value={f.availability} onChange={e => setF({ ...f, availability: e.target.value })} placeholder="Availability (e.g. 24/7)" className={inputCls} /><input value={f.region} onChange={e => setF({ ...f, region: e.target.value })} placeholder="Country or region" className={inputCls} />
      <button disabled={!f.name.trim() || !f.phone.trim()} onClick={add} className={btn()}>Save contact</button></Box>}
    {!rows ? <Empty text="Loading…" /> : rows.length === 0 ? <Empty text="No contacts added yet." /> : <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full min-w-[640px] text-left text-sm"><thead><tr className="text-[11px] uppercase tracking-wide text-slate-500"><th className="px-4 py-3">Name</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Phone</th><th className="px-4 py-3">Region</th><th className="px-4 py-3">Availability</th><th className="px-4 py-3" /></tr></thead><tbody>{rows.map(c => <tr key={c.id} className={`border-t border-slate-100 ${c.active ? '' : 'opacity-50'}`}><td className="px-4 py-3 font-semibold">{c.name}</td><td className="px-4 py-3 text-xs">{c.type}</td><td className="px-4 py-3"><a href={`tel:${c.phone}`} className="text-[#00806A] underline">{c.phone}</a></td><td className="px-4 py-3 text-xs">{c.region}</td><td className="px-4 py-3 text-xs">{c.availability || '—'}</td><td className="px-4 py-3 text-right">{admin && <button className={btn('ghost')} onClick={async () => { try { await api.patch(`/safety/contacts/${c.id}`, { active: !c.active }); await load(); } catch (e) { setError(errMsg(e, 'Could not update.')); } }}>{c.active ? 'Deactivate' : 'Activate'}</button>}</td></tr>)}</tbody></table></div>}
  </div>;
}

// ---------- audit ----------
export function Audit({ tick, setError }: { tick: number; setError: (s: string) => void }) {
  const [data, setData] = useState<Page<AuditRow> | null>(null); const [page, setPage] = useState(1); const [type, setType] = useState('');
  useEffect(() => { setPage(1); }, [type]);
  useEffect(() => { api.get<Page<AuditRow>>(`/safety/audit?page=${page}${type ? `&entityType=${type}` : ''}`).then(setData).catch(() => setError('Could not load the audit log.')); }, [page, type, tick, setError]);
  const [open, setOpen] = useState('');
  return <div><div className="mb-3 flex items-center gap-3"><select value={type} onChange={e => setType(e.target.value)} className={inputCls + ' max-w-[220px]'}><option value="">All records</option>{['SOS_ALERT', 'TRIP_REPORT', 'INVESTIGATION', 'SAFETY_OFFICER', 'SAFETY_CONFIG', 'EMERGENCY_CONTACT'].map(t => <option key={t}>{t}</option>)}</select><p className="text-xs text-slate-500">Read-only. Entries cannot be edited or deleted from this page.</p></div>
    {!data ? <Empty text="Loading…" /> : <><div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full min-w-[720px] text-left text-sm"><thead><tr className="text-[11px] uppercase tracking-wide text-slate-500"><th className="px-4 py-3">Time (Kigali)</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">By</th><th className="px-4 py-3">Entity</th><th className="px-4 py-3" /></tr></thead><tbody>{data.items.map(a => <><tr key={a.id} className="border-t border-slate-100"><td className="px-4 py-2.5 text-xs">{kigali(a.createdAt)}</td><td className="px-4 py-2.5 text-xs font-bold">{a.action.replaceAll('_', ' ')}</td><td className="px-4 py-2.5 text-xs">{a.actor ? `${fullName(a.actor)} (${a.actor.role})` : 'System'}</td><td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{a.entityType}{a.entityId ? ' · ' + a.entityId.slice(0, 8) : ''}</td><td className="px-4 py-2.5 text-right">{(a.beforeJson || a.afterJson) && <button className="text-xs font-semibold text-[#00806A]" onClick={() => setOpen(open === a.id ? '' : a.id)}>{open === a.id ? 'Hide' : 'Before / after'}</button>}</td></tr>{open === a.id && <tr key={a.id + 'd'} className="bg-slate-50"><td colSpan={5} className="px-4 py-2 font-mono text-[11px] text-slate-600">before: {a.beforeJson ?? '—'}<br />after: {a.afterJson ?? '—'}</td></tr>}</>)}</tbody></table></div><Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} /></>}</div>;
}

// ---------- settings ----------
const CFG: [string, string][] = [['ackTargetSeconds', 'Acknowledge target (seconds)'], ['escalateL2Seconds', 'Escalate to Level 2 if unacknowledged after (seconds)'], ['escalateL3Seconds', 'Escalate to Level 3 after (seconds)'], ['escalateL4Seconds', 'Escalate to Level 4 (management) after (seconds)']];
export function SettingsSection({ setError }: { setError: (s: string) => void }) {
  const [cfg, setCfg] = useState<Record<string, any> | null>(null); const [saved, setSaved] = useState('');
  useEffect(() => { api.get<Record<string, any>>('/safety/config').then(setCfg).catch(() => setError('Could not load settings.')); }, [setError]);
  if (!cfg) return <Empty text="Loading…" />;
  const save = async () => { try { const body: any = {}; for (const [k] of CFG) body[k] = Number(cfg[k]); const r = await api.put<Record<string, any>>('/safety/config', body); setCfg({ ...r, canEdit: true }); setSaved('Saved. The change is in the audit log.'); } catch (e) { setError(errMsg(e, 'Could not save settings.')); } };
  return <Box className="max-w-xl space-y-3 p-5"><Label>Escalation rules</Label><p className="text-sm text-slate-600">An alert that nobody acknowledges is raised to the next level and managers are notified. Escalation never closes or resolves an incident, and never contacts outside services.</p>
    {CFG.map(([k, l]) => <div key={k}><p className="mb-1 text-xs font-semibold text-slate-700">{l}</p><input type="number" min={10} disabled={!cfg.canEdit} value={cfg[k]} onChange={e => setCfg({ ...cfg, [k]: e.target.value })} className={inputCls} /></div>)}
    {cfg.canEdit ? <button onClick={save} className={btn()}>Save settings</button> : <p className="text-xs text-slate-500">Only a Safety Administrator can change these.</p>}{saved && <p className="text-xs font-semibold text-emerald-700">{saved}</p>}</Box>;
}

// ---------- analytics ----------
type Analytics = { total: number; driverSos: number; passengerSos: number; open: number; resolved: number; avgAckSeconds: number | null; avgResolveSeconds: number | null; resolveSample: number; escalated: number; escalationRatePct: number | null; byDay: { date: string; count: number }[]; byLocation: { area: string; count: number }[]; reportCategories: { reason: string; count: number }[]; repeat: { name: string; count: number }[]; officers: { officerId: string; name: string; assigned: number; resolved: number; avgAckSeconds: number | null }[] };
function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return rows.length === 0 ? <p className="text-sm text-slate-500">No data in this range.</p> : <div className="space-y-1.5">{rows.map(r => <div key={r.label} className="flex items-center gap-2 text-xs"><span className="w-28 shrink-0 truncate text-slate-600">{r.label}</span><div className="h-3 flex-1 rounded bg-slate-100"><div className="h-3 rounded bg-[#00806A]" style={{ width: `${(r.value / max) * 100}%` }} /></div><span className="w-8 text-right font-bold">{r.value}</span></div>)}</div>;
}
export function AnalyticsSection({ setError }: { setError: (s: string) => void }) {
  const [range, setRange] = useState('30'); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [d, setD] = useState<Analytics | null>(null);
  const qs = range === 'custom' ? (from && to ? `from=${new Date(from + 'T00:00:00+02:00').toISOString()}&to=${new Date(to + 'T23:59:59+02:00').toISOString()}` : '') : `days=${range}`;
  useEffect(() => { if (!qs) return; api.get<Analytics>(`/safety/analytics?${qs}`).then(setD).catch(() => setError('Could not load analytics.')); }, [qs, setError]);
  const exportCsv = async () => { try { const r = await api.get<{ filename: string; csv: string }>(`/safety/analytics/export?${qs}`); const url = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv' })); const a = document.createElement('a'); a.href = url; a.download = r.filename; a.click(); URL.revokeObjectURL(url); } catch (e) { setError(errMsg(e, 'Could not export.')); } };
  const stat = (l: string, v: string | number) => <Box className="p-4"><Label>{l}</Label><p className="mt-1 text-2xl font-black text-slate-900">{v}</p></Box>;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2"><Tabs items={[['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['custom', 'Custom']]} value={range} onChange={setRange} />{range === 'custom' && <><input type="date" value={from} onChange={e => setFrom(e.target.value)} className={inputCls + ' max-w-[160px]'} /><input type="date" value={to} onChange={e => setTo(e.target.value)} className={inputCls + ' max-w-[160px]'} /></>}<button onClick={exportCsv} disabled={!qs} className={btn('ghost') + ' ml-auto flex items-center gap-1'}><Download size={12} /> Export CSV</button></div>
    {!d ? <Empty text={qs ? 'Loading…' : 'Choose a start and end date.'} /> : <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{stat('SOS alerts', d.total)}{stat('Open / resolved', `${d.open} / ${d.resolved}`)}{stat('Avg time to acknowledge', fmtDuration(d.avgAckSeconds))}{stat('Avg time to resolve', d.avgResolveSeconds == null ? '—' : fmtDuration(d.avgResolveSeconds))}{stat('Escalation rate', d.escalationRatePct == null ? '—' : `${d.escalationRatePct}%`)}{stat('Driver SOS', d.driverSos)}{stat('Passenger SOS', d.passengerSos)}{stat('Escalated', d.escalated)}</div>
      {d.resolveSample < d.resolved && <p className="text-[11px] text-slate-500">Resolution time only counts incidents closed after this feature was added ({d.resolveSample} of {d.resolved}).</p>}
      <div className="grid gap-4 lg:grid-cols-2"><Box className="p-4"><Label>Incidents by day</Label><div className="mt-3"><Bars rows={d.byDay.map(x => ({ label: x.date, value: x.count }))} /></div></Box><Box className="p-4"><Label>Incidents by area (about 1 km)</Label><div className="mt-3"><Bars rows={d.byLocation.map(x => ({ label: x.area, value: x.count }))} /></div></Box><Box className="p-4"><Label>Safety report categories</Label><div className="mt-3"><Bars rows={d.reportCategories.map(x => ({ label: x.reason.replaceAll('_', ' '), value: x.count }))} /></div></Box><Box className="p-4"><Label>Repeat incidents (same person, 2 or more)</Label><div className="mt-3"><Bars rows={d.repeat.map(x => ({ label: x.name, value: x.count }))} /></div></Box></div>
      <Box className="overflow-x-auto"><div className="p-4 pb-0"><Label>Officer performance</Label></div>{d.officers.length === 0 ? <p className="p-4 text-sm text-slate-500">No assigned incidents in this range.</p> : <table className="w-full text-left text-sm"><thead><tr className="text-[11px] uppercase text-slate-500"><th className="px-4 py-2">Officer</th><th className="px-4 py-2">Assigned</th><th className="px-4 py-2">Resolved</th><th className="px-4 py-2">Avg acknowledge</th></tr></thead><tbody>{d.officers.map(o => <tr key={o.officerId} className="border-t border-slate-100"><td className="px-4 py-2 font-semibold">{o.name}</td><td className="px-4 py-2">{o.assigned}</td><td className="px-4 py-2">{o.resolved}</td><td className="px-4 py-2">{fmtDuration(o.avgAckSeconds)}</td></tr>)}</tbody></table>}</Box></>}
  </div>;
}
