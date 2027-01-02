'use client';
import { useEffect, useRef, useState } from 'react';
import { api, fetchBlobUrl } from '@/lib/api/client';

type Tab = 'directory' | 'me' | 'photos' | 'departments' | 'audit';
const WORK_MODES = ['ON_SITE', 'REMOTE', 'HYBRID', 'FIELD'];
const msg = (e: any) => String(e?.message ?? e ?? 'Something went wrong');

function Photo({ id, name }: { id: string; name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let u = ''; fetchBlobUrl(`/staff-identity/staff/${id}/photo`).then(x => { u = x; setSrc(x); }).catch(() => setSrc(null)); return () => { if (u) URL.revokeObjectURL(u); }; }, [id]);
  return src ? <img src={src} alt={name} className="h-12 w-12 rounded-full object-cover" /> : <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-200 text-sm font-bold text-slate-500">{name.slice(0, 1).toUpperCase()}</div>;
}

function PendingPreview({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let u = ''; fetchBlobUrl(`/staff-identity/photos/${id}/preview`).then(x => { u = x; setSrc(x); }).catch(() => {}); return () => { if (u) URL.revokeObjectURL(u); }; }, [id]);
  return src ? <img src={src} alt="Pending" className="h-28 w-28 rounded-xl object-cover" /> : <div className="h-28 w-28 rounded-xl bg-slate-100" />;
}

export default function PeoplePage() {
  const [tab, setTab] = useState<Tab>('directory');
  const [me, setMe] = useState<any>(null);
  const [error, setError] = useState(''); const [note, setNote] = useState('');
  const isAdmin = me?.role === 'ADMIN';
  const heldRoles: string[] = me?.accessRoles ?? (me?.accessRole ? [me.accessRole] : []);
  const isHr = isAdmin || heldRoles.includes('HR');

  useEffect(() => { api.get<any>('/admin/me').then(setMe).catch(e => setError(msg(e))); }, []);

  const tabs: [Tab, string][] = [['directory', 'Directory'], ['me', 'My photo & alerts'], ...(isHr ? [['photos', 'Photos to review'], ['departments', 'Departments']] as [Tab, string][] : []), ['audit', 'Audit log']];
  return (
    <div className="space-y-5">
      <div><h1 className="text-xl font-extrabold text-slate-900">People</h1><p className="text-sm text-slate-500">Employee IDs, departments, managers and photos. Salary is never shown here.</p></div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {note && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{note}</p>}
      <div className="flex flex-wrap gap-2">{tabs.map(([k, l]) => <button key={k} onClick={() => { setTab(k); setError(''); setNote(''); }} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === k ? 'bg-[#00A082] text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'}`}>{l}</button>)}</div>
      {tab === 'directory' && <Directory isHr={isHr} isAdmin={isAdmin} setError={setError} setNote={setNote} />}
      {tab === 'me' && <MyArea setError={setError} setNote={setNote} />}
      {tab === 'photos' && isHr && <PhotoReview setError={setError} setNote={setNote} />}
      {tab === 'departments' && isHr && <Departments setError={setError} setNote={setNote} />}
      {tab === 'audit' && <AuditViewer setError={setError} setNote={setNote} />}
    </div>
  );
}

function Directory({ isHr, isAdmin, setError, setNote }: { isHr: boolean; isAdmin: boolean; setError: (s: string) => void; setNote: (s: string) => void }) {
  const [rows, setRows] = useState<any[]>([]); const [depts, setDepts] = useState<any[]>([]); const [q, setQ] = useState(''); const [edit, setEdit] = useState<any>(null); const [plan, setPlan] = useState<any>(null);
  const load = () => { api.get<any[]>('/staff-identity/directory').then(setRows).catch(e => setError(msg(e))); api.get<any[]>('/staff-identity/departments').then(setDepts).catch(() => {}); };
  useEffect(load, []);
  const shown = rows.filter(r => `${r.name} ${r.displayName ?? ''} ${r.employeeCode ?? ''} ${r.role}`.toLowerCase().includes(q.toLowerCase()));
  const save = async () => { try { await api.patch(`/staff-identity/staff/${edit.id}`, { displayName: edit.displayName, departmentId: edit.departmentId || null, managerId: edit.managerId || null, workMode: edit.workMode || null, canViewAudit: edit.canViewAudit }); setNote('Saved'); setEdit(null); load(); } catch (e) { setError(msg(e)); } };
  const resetAuth = async () => { if (!window.confirm(`Reset the authenticator for ${edit.name}? They must sign in again and set up a new one.`)) return; try { await api.post(`/staff-identity/staff/${edit.id}/reset-authenticator`); setNote('Authenticator reset'); setEdit(null); } catch (e) { setError(msg(e)); } };
  const dry = async () => { try { setPlan(await api.post('/staff-identity/codes/backfill', { dryRun: true })); } catch (e) { setError(msg(e)); } };
  const apply = async () => { if (!window.confirm(`Give employee codes to ${plan.assignments.length} staff? Codes are never reused.`)) return; try { const r: any = await api.post('/staff-identity/codes/backfill', { dryRun: false }); setNote(`${r.assigned} codes assigned`); setPlan(null); load(); } catch (e) { setError(msg(e)); } };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, code or role" className="w-72 rounded-lg border border-slate-200 px-3 py-2 text-sm" />{isHr && <button onClick={dry} className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white">Preview employee codes</button>}</div>
      {plan && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm"><p className="font-semibold">Preview only. Nothing has changed yet.</p><p>{plan.assignments.length} staff would get a code ({plan.alreadyCoded} already have one).</p>{plan.assignments.slice(0, 20).map((a: any) => <p key={a.staffId}>{a.code} : {a.name}</p>)}<p className="mt-2">Missing email: {plan.issues.missingEmail.length} · Duplicate emails: {plan.issues.duplicateEmail.length} · No login account: {plan.issues.noLoginAccount.length}</p>{plan.assignments.length > 0 && <button onClick={apply} className="mt-3 rounded-lg bg-[#00A082] px-3 py-2 font-semibold text-white">Assign these codes</button>}</div>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{shown.map(r => (
        <div key={r.id} className="flex gap-3 rounded-xl bg-white p-4 ring-1 ring-slate-200">
          <Photo id={r.id} name={r.displayName || r.name} />
          <div className="min-w-0 flex-1"><p className="truncate font-bold text-slate-900">{r.displayName || r.name}</p><p className="text-xs font-semibold text-[#00A082]">{r.employeeCode ?? 'No code yet'}</p><p className="text-xs text-slate-500">{r.role}{r.departmentRef?.name ? ` · ${r.departmentRef.name}` : ''}</p><p className="text-xs text-slate-400">{r.manager ? `Reports to ${r.manager.name}` : 'No manager set'}{r.workMode ? ` · ${r.workMode.replace('_', ' ').toLowerCase()}` : ''}</p>{isHr && <button onClick={() => setEdit({ ...r })} className="mt-1 text-xs font-semibold text-slate-600 underline">Edit</button>}</div>
        </div>))}</div>
      {edit && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5">
        <h2 className="font-bold">{edit.name} <span className="text-[#00A082]">{edit.employeeCode}</span></h2>
        <label className="block text-xs font-semibold text-slate-600">Display name<input value={edit.displayName ?? ''} onChange={e => setEdit({ ...edit, displayName: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" /></label>
        <label className="block text-xs font-semibold text-slate-600">Department<select value={edit.departmentId ?? ''} onChange={e => setEdit({ ...edit, departmentId: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"><option value="">None</option>{depts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label className="block text-xs font-semibold text-slate-600">Manager<select value={edit.managerId ?? ''} onChange={e => setEdit({ ...edit, managerId: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"><option value="">None</option>{rows.filter(x => x.id !== edit.id).map(x => <option key={x.id} value={x.id}>{x.name} {x.employeeCode ?? ''}</option>)}</select></label>
        <label className="block text-xs font-semibold text-slate-600">Work mode<select value={edit.workMode ?? ''} onChange={e => setEdit({ ...edit, workMode: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"><option value="">Not set</option>{WORK_MODES.map(w => <option key={w} value={w}>{w.replace('_', ' ')}</option>)}</select></label>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={!!edit.canViewAudit} onChange={e => setEdit({ ...edit, canViewAudit: e.target.checked })} />Can open the audit log</label>
        {isAdmin && <button onClick={resetAuth} className="text-xs font-semibold text-red-600 underline">Reset authenticator (lost phone)</button>}
        <div className="flex justify-end gap-2"><button onClick={() => setEdit(null)} className="rounded-lg px-3 py-2 text-sm">Cancel</button><button onClick={save} className="rounded-lg bg-[#00A082] px-4 py-2 text-sm font-semibold text-white">Save</button></div>
      </div></div>}
    </div>
  );
}

function MyArea({ setError, setNote }: { setError: (s: string) => void; setNote: (s: string) => void }) {
  const [list, setList] = useState<any[]>([]); const [mine, setMine] = useState<any>(null); const fileRef = useRef<HTMLInputElement>(null);
  const load = () => { api.get<any[]>('/staff-identity/notifications').then(setList).catch(() => {}); api.get<any>('/staff-identity/me').then(setMine).catch(() => {}); };
  useEffect(load, []);
  const pick = (f?: File | null) => { if (!f || !mine) { setError('Your account has no staff record to attach a photo to.'); return; } if (f.size > 5 * 1024 * 1024) { setError('Photo is over 5 MB'); return; } const r = new FileReader(); r.onload = async () => { try { await api.post(`/staff-identity/staff/${mine.id}/photo`, { image: r.result }); setNote('Photo sent to HR for approval'); } catch (e) { setError(msg(e)); } }; r.readAsDataURL(f); };
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200"><p className="font-bold">Your headshot</p><p className="text-sm text-slate-500">A clear face photo, JPEG, PNG or WebP, up to 5 MB. HR approves it before it shows to others.</p><input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="mt-3 text-sm" onChange={e => pick(e.target.files?.[0])} /></div>
      <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200"><p className="mb-2 font-bold">Alerts</p>{list.length === 0 && <p className="text-sm text-slate-400">Nothing yet.</p>}{list.map(n => <div key={n.id} className="flex items-start justify-between border-t py-2 text-sm"><div><p className={n.readAt ? 'text-slate-500' : 'font-semibold'}>{n.title}</p>{n.body && <p className="text-xs text-slate-500">{n.body}</p>}</div>{!n.readAt && <button onClick={async () => { await api.post(`/staff-identity/notifications/${n.id}/read`); load(); }} className="text-xs underline">Mark read</button>}</div>)}</div>
    </div>
  );
}

function PhotoReview({ setError, setNote }: { setError: (s: string) => void; setNote: (s: string) => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const load = () => api.get<any[]>('/staff-identity/photos/pending').then(setRows).catch(e => setError(msg(e)));
  useEffect(() => { load(); }, []);
  const approve = async (id: string) => { try { await api.post(`/staff-identity/photos/${id}/approve`); setNote('Approved'); load(); } catch (e) { setError(msg(e)); } };
  const reject = async (id: string) => { const reason = window.prompt('Why is this photo not accepted?'); if (!reason) return; try { await api.post(`/staff-identity/photos/${id}/reject`, { reason }); setNote('Rejected'); load(); } catch (e) { setError(msg(e)); } };
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{rows.length === 0 && <p className="text-sm text-slate-400">No photos waiting.</p>}{rows.map(r => <div key={r.id} className="flex gap-3 rounded-xl bg-white p-4 ring-1 ring-slate-200"><PendingPreview id={r.id} /><div><p className="font-bold">{r.staff.name}</p><p className="text-xs text-[#00A082]">{r.staff.employeeCode ?? 'No code'}</p><div className="mt-3 flex gap-2"><button onClick={() => approve(r.id)} className="rounded-lg bg-[#00A082] px-3 py-1.5 text-xs font-semibold text-white">Approve</button><button onClick={() => reject(r.id)} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold">Reject</button></div></div></div>)}</div>;
}

function Departments({ setError, setNote }: { setError: (s: string) => void; setNote: (s: string) => void }) {
  const [rows, setRows] = useState<any[]>([]); const [name, setName] = useState('');
  const load = () => api.get<any[]>('/staff-identity/departments').then(setRows).catch(e => setError(msg(e)));
  useEffect(() => { load(); }, []);
  const add = async () => { try { await api.post('/staff-identity/departments', { name }); setName(''); setNote('Department added'); load(); } catch (e) { setError(msg(e)); } };
  return <div className="max-w-lg space-y-3"><div className="flex gap-2"><input value={name} onChange={e => setName(e.target.value)} placeholder="New department" className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" /><button onClick={add} className="rounded-lg bg-[#00A082] px-4 py-2 text-sm font-semibold text-white">Add</button></div>{rows.map(d => <div key={d.id} className="flex justify-between rounded-lg bg-white px-4 py-2 text-sm ring-1 ring-slate-200"><span className="font-semibold">{d.name}</span><span className="text-slate-500">{d._count?.members ?? 0} people</span></div>)}</div>;
}

function AuditViewer({ setError, setNote }: { setError: (s: string) => void; setNote: (s: string) => void }) {
  const [f, setF] = useState({ module: '', result: '', employeeCode: '', action: '' }); const [data, setData] = useState<any>(null); const [verify, setVerify] = useState<any>(null);
  const qs = () => new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v))).toString();
  const run = async () => { try { setData(await api.get(`/staff-identity/audit?${qs()}`)); setError(''); } catch (e) { setData(null); setError(msg(e)); } };
  const exportCsv = async () => { try { const u = await fetchBlobUrl(`/staff-identity/audit/export?${qs()}`); const a = document.createElement('a'); a.href = u; a.download = 'zana-audit.csv'; a.click(); setNote('Export downloaded and recorded in the audit log'); } catch (e) { setError(msg(e)); } };
  const check = async () => { try { setVerify(await api.post('/staff-identity/audit/verify')); } catch (e) { setError(msg(e)); } };
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">Only admins and staff you have given audit access can open this. Opening, exporting and verifying are themselves recorded.</p>
      <div className="flex flex-wrap gap-2">{(['module', 'result', 'employeeCode', 'action'] as const).map(k => <input key={k} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} placeholder={k === 'employeeCode' ? 'Employee code' : k[0].toUpperCase() + k.slice(1)} className="w-40 rounded-lg border border-slate-200 px-3 py-2 text-sm" />)}<button onClick={run} className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white">Search</button><button onClick={exportCsv} className="rounded-lg bg-white px-3 py-2 text-sm font-semibold ring-1 ring-slate-300">Export CSV</button><button onClick={check} className="rounded-lg bg-white px-3 py-2 text-sm font-semibold ring-1 ring-slate-300">Verify chain</button></div>
      {verify && <p className={`rounded-lg px-3 py-2 text-sm ${verify.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{verify.ok ? `Chain intact. ${verify.checked} protected entries checked.` : `Chain broken at entry ${verify.brokenAtSeq}: ${verify.reason}`}</p>}
      {data && <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200"><table className="w-full text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr>{['Time', 'Who', 'Module', 'Action', 'Entity', 'Result'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead><tbody>{data.items.map((r: any) => <tr key={r.id} className="border-t"><td className="px-3 py-2 whitespace-nowrap">{new Date(r.createdAt).toLocaleString()}</td><td className="px-3 py-2">{r.employeeCode ?? r.actorType ?? r.actorId ?? ''}</td><td className="px-3 py-2">{r.module ?? ''}</td><td className="px-3 py-2">{r.action}</td><td className="px-3 py-2">{r.entityType}</td><td className={`px-3 py-2 font-semibold ${r.result === 'SUCCESS' ? 'text-emerald-600' : r.result ? 'text-red-600' : ''}`}>{r.result ?? ''}</td></tr>)}</tbody></table>{data.items.length === 0 && <p className="p-4 text-sm text-slate-400">No entries match.</p>}</div>}
    </div>
  );
}
