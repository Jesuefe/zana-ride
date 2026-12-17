'use client';

import { useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';
import { stamp } from '../../../components/perf';

const box = 'rounded-xl border border-slate-200 bg-white';
const TYPE: Record<string, string> = { AUTH_FAIL: 'Failed sign-in', RATE_LIMITED: 'Too many requests', AUTO_BLOCK: 'Blocked automatically', ADMIN_BLOCK: 'Blocked by an admin', ADMIN_UNBLOCK: 'Unblocked by an admin', BLOCKED_REQUEST: 'Blocked visitor turned away' };
const SEV: Record<string, string> = { INFO: 'bg-slate-100 text-slate-700', WARN: 'bg-amber-100 text-amber-700', HIGH: 'bg-red-100 text-red-700' };

export default function SecurityPage() {
  const [o, setO] = useState<any>(null); const [events, setEvents] = useState<any[]>([]); const [blocked, setBlocked] = useState<any[]>([]);
  const [type, setType] = useState(''); const [ip, setIp] = useState(''); const [reason, setReason] = useState(''); const [msg, setMsg] = useState('');
  const load = () => {
    api.get<any>('/admin/security/overview').then(setO).catch(() => setMsg('Could not load the security overview.'));
    api.get<any[]>(`/admin/security/events${type ? `?type=${type}` : ''}`).then(setEvents).catch(() => {});
    api.get<any[]>('/admin/security/blocked').then(setBlocked).catch(() => {});
  };
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [type]);
  const block = async (addr: string, why?: string) => { setMsg(''); try { await api.post('/admin/security/block', { ip: addr, reason: why || 'Blocked by admin', hours: 24 }); setIp(''); setReason(''); load(); setMsg(`${addr} is blocked for 24 hours.`); } catch (e: any) { setMsg(e?.response?.data?.message || 'Could not block that address.'); } };
  const unblock = async (addr: string) => { setMsg(''); try { await api.post('/admin/security/unblock', { ip: addr }); load(); setMsg(`${addr} can reach Zana again.`); } catch { setMsg('Could not unblock.'); } };
  return <>
    <div className="mb-3"><h1 className="text-xl font-black text-slate-900">Security centre</h1><p className="text-sm text-slate-500">Attacks on the Zana API in real time. Addresses that keep guessing sign-ins or hammering the API are blocked automatically, and you are alerted.</p></div>
    {msg && <p className="mb-3 rounded-lg bg-blue-50 p-2 text-sm text-blue-900">{msg}</p>}
    {o && <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{[['Events, last 24 hours', o.last24h], ['Blocked right now', o.blockedNow], ['Blocked automatically (24 h)', o.byType.find((t: any) => t.type === 'AUTO_BLOCK')?.count ?? 0], ['Failed sign-ins (24 h)', o.byType.find((t: any) => t.type === 'AUTH_FAIL')?.count ?? 0]].map(([l, v]) => <div key={String(l)} className={box + ' p-4'}><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{l}</p><p className="mt-1 text-lg font-black text-slate-900">{v}</p></div>)}</div>}
    {o && <p className="mb-4 text-xs text-slate-500">Rules: {o.rules.authFailsToBlock} failed sign-ins or {o.rules.rateLimitedToBlock} refused requests within {o.rules.windowMinutes} minutes blocks an address for {o.rules.firstBlockHours} hour, then {o.rules.repeatBlockHours} hours if it comes back. Internal addresses are never blocked.</p>}
    <div className="grid gap-4 lg:grid-cols-2">
      <div className={box + ' p-4'}><h2 className="mb-2 text-sm font-black text-slate-900">Most active addresses (24 h)</h2>
        {o?.topAddresses?.length ? <table className="w-full text-left text-sm"><tbody>{o.topAddresses.map((t: any) => <tr key={t.ip} className="border-t border-slate-100"><td className="py-1.5 font-mono text-xs">{t.ip}</td><td className="text-xs text-slate-500">{t.count} events</td><td className="text-right">{t.blocked ? <span className="text-xs font-bold text-red-700">Blocked</span> : <button onClick={() => block(t.ip, 'Blocked from the security centre')} className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-bold text-slate-700">Block</button>}</td></tr>)}</tbody></table> : <p className="text-sm text-slate-500">No suspicious activity.</p>}
      </div>
      <div className={box + ' p-4'}><h2 className="mb-2 text-sm font-black text-slate-900">Block an address</h2>
        <div className="flex flex-wrap gap-2"><input value={ip} onChange={e => setIp(e.target.value)} placeholder="IP address" className="w-44 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-sm" /><input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason (optional)" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" /><button disabled={!ip.trim()} onClick={() => block(ip.trim(), reason)} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Block 24 h</button></div>
        <h2 className="mb-2 mt-4 text-sm font-black text-slate-900">Blocked now</h2>
        {blocked.length ? <table className="w-full text-left text-sm"><tbody>{blocked.map(b => <tr key={b.ip} className="border-t border-slate-100"><td className="py-1.5 font-mono text-xs">{b.ip}</td><td className="text-xs text-slate-600">{b.reason}</td><td className="text-xs text-slate-500">{b.expiresAt ? `until ${stamp(b.expiresAt)}` : 'no end'}</td><td className="text-right"><button onClick={() => unblock(b.ip)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-bold text-slate-700">Unblock</button></td></tr>)}</tbody></table> : <p className="text-sm text-slate-500">Nobody is blocked.</p>}
      </div>
    </div>
    <div className="mb-2 mt-4 flex flex-wrap gap-1">{[['', 'All'], ['AUTH_FAIL', 'Failed sign-ins'], ['RATE_LIMITED', 'Too many requests'], ['AUTO_BLOCK', 'Auto blocks'], ['ADMIN_BLOCK', 'Admin blocks']].map(([k, l]) => <button key={k} onClick={() => setType(k)} className={`rounded-full border px-3 py-1 text-xs font-bold ${type === k ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-600'}`}>{l}</button>)}</div>
    <div className={box + ' overflow-x-auto'}><table className="w-full min-w-[720px] text-left text-sm">
      <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500">{['When', 'What', 'Level', 'Address', 'Where', 'Detail'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
      <tbody>{events.map(e => <tr key={e.id} className="border-t border-slate-100"><td className="px-3 py-2 text-xs text-slate-500">{stamp(e.createdAt)}</td><td className="px-3 text-xs">{TYPE[e.type] ?? e.type}</td><td className="px-3"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${SEV[e.severity]}`}>{e.severity}</span></td><td className="px-3 font-mono text-xs">{e.ip ?? '—'}</td><td className="px-3 text-xs text-slate-600">{e.path ?? '—'}</td><td className="max-w-xs px-3 text-xs text-slate-600">{e.detail ?? '—'}</td></tr>)}
        {events.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-sm text-slate-500">No events yet.</td></tr>}</tbody></table></div>
  </>;
}
