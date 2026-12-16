'use client';

import { useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';
import { stamp } from '../../../components/perf';

const box = 'rounded-xl border border-slate-200 bg-white';
const PILL: Record<string, string> = { PENDING: 'bg-sky-100 text-sky-700', HELD: 'bg-amber-100 text-amber-700', REWARDED: 'bg-emerald-100 text-emerald-700', REJECTED: 'bg-red-100 text-red-700' };
const LABEL: Record<string, string> = { PENDING: 'Waiting for first order', HELD: 'Held for review', REWARDED: 'Rewarded', REJECTED: 'Rejected' };
const CFG: [string, string][] = [['rewardPoints', 'Points for each side (1 point = 50 RWF)'], ['applyWithinDays', 'Code must be used within (days of signup)'], ['maxRewardsPerReferrerPerMonth', 'Max rewards per person per month'], ['monthlyPointBudget', 'Monthly budget (points, both sides)'], ['burstLimit', 'Codes in one hour before a review']];

export default function ReferralsPage() {
  const [d, setD] = useState<any>(null); const [status, setStatus] = useState('HELD'); const [cfg, setCfg] = useState<any>(null); const [showCfg, setShowCfg] = useState(false); const [msg, setMsg] = useState('');
  const load = () => api.get<any>(`/admin/referrals${status ? `?status=${status}` : ''}`).then(r => { setD(r); setCfg(r.config); }).catch(() => setMsg('Could not load referrals.'));
  useEffect(() => { load(); }, [status]);
  const decide = async (id: string, decision: string) => { setMsg(''); try { await api.post(`/admin/referrals/${id}/decide`, { decision }); load(); } catch { setMsg('Could not save the decision.'); } };
  const save = async () => { setMsg(''); try { setCfg(await api.put('/admin/referrals/config', cfg)); setMsg('Settings saved.'); load(); } catch { setMsg('Could not save the settings.'); } };
  return <>
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><h1 className="text-xl font-black text-slate-900">Invite-a-friend</h1><p className="text-sm text-slate-500">Customers invite friends with a code. Both get Zana Points after the friend&apos;s first completed order. Suspicious cases wait here for you.</p></div>
      <button onClick={() => setShowCfg(!showCfg)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700">Settings</button></div>
    {msg && <p className="mb-3 rounded-lg bg-blue-50 p-2 text-sm text-blue-900">{msg}</p>}
    {showCfg && cfg && <div className={box + ' mb-4 p-4'}><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{CFG.map(([k, l]) => <label key={k} className="text-xs text-slate-600">{l}<input type="number" value={cfg[k]} onChange={e => setCfg({ ...cfg, [k]: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" /></label>)}</div><button onClick={save} className="mt-3 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">Save settings</button></div>}
    {d && <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">{[['Waiting', d.counts.PENDING ?? 0], ['Held for review', d.counts.HELD ?? 0], ['Rewarded', d.counts.REWARDED ?? 0], ['Rejected', d.counts.REJECTED ?? 0], ['Issued this month', `${d.pointsIssuedThisMonth} pts (${d.rwfIssuedThisMonth.toLocaleString()} RWF)`]].map(([l, v]) => <div key={String(l)} className={box + ' p-4'}><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{l}</p><p className="mt-1 text-lg font-black text-slate-900">{v}</p></div>)}</div>}
    <div className="mb-2 flex gap-1">{[['HELD', 'Held'], ['PENDING', 'Waiting'], ['REWARDED', 'Rewarded'], ['REJECTED', 'Rejected'], ['', 'All']].map(([k, l]) => <button key={k} onClick={() => setStatus(k)} className={`rounded-full border px-3 py-1 text-xs font-bold ${status === k ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-600'}`}>{l}</button>)}</div>
    {!d ? <p className="p-8 text-center text-sm text-slate-500">Loading…</p> : <div className={box + ' overflow-x-auto'}><table className="w-full min-w-[720px] text-left text-sm">
      <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500">{['Invited by', 'Friend', 'Status', 'Note', 'When', ''].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
      <tbody>{d.rows.map((r: any) => <tr key={r.id} className="border-t border-slate-100"><td className="px-3 py-2 text-xs">{r.referrerName}</td><td className="px-3 text-xs">{r.refereeName}</td><td className="px-3"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${PILL[r.status]}`}>{LABEL[r.status]}</span></td><td className="max-w-xs px-3 text-xs text-slate-600">{r.note ?? '—'}</td><td className="px-3 text-xs text-slate-500">{stamp(r.createdAt)}</td>
        <td className="px-3">{r.status === 'HELD' && <span className="flex gap-1"><button onClick={() => decide(r.id, 'APPROVE')} className="rounded-lg bg-emerald-600 px-2 py-1 text-xs font-bold text-white">Allow</button><button onClick={() => decide(r.id, 'REJECT')} className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-bold text-slate-700">Reject</button></span>}</td></tr>)}
        {d.rows.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-sm text-slate-500">Nothing here.</td></tr>}</tbody></table></div>}
  </>;
}
