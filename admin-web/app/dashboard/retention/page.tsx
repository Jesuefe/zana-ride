'use client';

import { useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';
import { stamp } from '../../../components/perf';

const box = 'rounded-xl border border-slate-200 bg-white';
const SEG: Record<string, { label: string; color: string; hint: string }> = {
  PROSPECT: { label: 'Signed up, never used', color: 'bg-slate-400', hint: 'Has an account but no completed order or ride' },
  NEW: { label: 'New', color: 'bg-sky-500', hint: 'First order within the last 30 days' },
  ACTIVE: { label: 'Active', color: 'bg-emerald-500', hint: 'Using Zana on their usual rhythm' },
  LOYAL: { label: 'Loyal', color: 'bg-violet-500', hint: '6 or more orders or rides in 90 days' },
  SLIPPING: { label: 'Slipping', color: 'bg-amber-500', hint: 'Quiet longer than 30 days and than 1.5 times their usual gap' },
  LOST: { label: 'Lost', color: 'bg-red-500', hint: 'No activity for over 90 days' },
};
const RISK: Record<string, string> = { HIGH: 'bg-red-100 text-red-700', MEDIUM: 'bg-amber-100 text-amber-700', NONE: 'bg-emerald-100 text-emerald-700' };
const PRODUCTS: Record<string, string> = { RIDE: 'Rides', ORDER: 'Orders', DELIVERY: 'Parcels' };
const heat = (v: number | null) => (v == null ? 'bg-slate-50 text-slate-300' : v >= 40 ? 'bg-emerald-200 text-emerald-900' : v >= 20 ? 'bg-emerald-100 text-emerald-800' : v >= 10 ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800');

export default function RetentionPage() {
  const [d, setD] = useState<any>(null); const [err, setErr] = useState(''); const [product, setProduct] = useState('');
  const [seg, setSeg] = useState(''); const [risk, setRisk] = useState('HIGH'); const [consent, setConsent] = useState(false); const [search, setSearch] = useState('');
  const [list, setList] = useState<any>(null); const [page, setPage] = useState(1);
  const [tc, setTc] = useState<any>(null); const [showTiers, setShowTiers] = useState(false); const [tmsg, setTmsg] = useState('');
  useEffect(() => { api.get<any>('/admin/retention/tiers').then(setTc).catch(() => undefined); }, []);
  const saveTiers = async () => { setTmsg(''); try { setTc(await api.put('/admin/retention/tiers', tc)); setTmsg('Saved.'); } catch { setTmsg('Could not save.'); } };
  useEffect(() => { setD(null); api.get<any>(`/admin/retention/overview${product ? `?product=${product}` : ''}`).then(setD).catch(() => setErr('Could not load retention figures.')); }, [product]);
  useEffect(() => { setList(null); const q = new URLSearchParams({ page: String(page) }); if (seg) q.set('segment', seg); if (risk) q.set('risk', risk); if (consent) q.set('consent', '1'); if (search) q.set('search', search); api.get<any>(`/admin/retention/customers?${q}`).then(setList).catch(() => setList({ rows: [], total: 0 })); }, [seg, risk, consent, search, page]);
  const total = d ? Math.max(1, d.customers) : 1;
  const kpi = (label: string, value: any, hint?: string) => <div className={box + ' p-4'}><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 text-2xl font-black text-slate-900">{value ?? '—'}</p>{hint && <p className="text-[11px] text-slate-500">{hint}</p>}</div>;
  return <>
    <div className="mb-3"><h1 className="text-xl font-black text-slate-900">Customer retention</h1><p className="text-sm text-slate-500">Who is active, who is slipping away, and which weekly groups of new customers come back. Updated every few minutes.</p></div>
    {err && <p className="mb-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
    {!d ? <p className="p-8 text-center text-sm text-slate-500">Loading…</p> : <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {kpi('Customers', d.customers, `${d.kpis.everUsed} have completed something`)}
        {kpi('Active in 30 days', d.customers ? `${Math.round((d.kpis.active30 / d.customers) * 100)}%` : '—', `${d.kpis.active30} of ${d.customers} customers`)}
        {kpi('Came back (2+)', d.kpis.repeatPct == null ? '—' : `${Math.round((d.kpis.repeatPct * d.kpis.everUsed) / 100)} of ${d.kpis.everUsed}`, 'Customers who have used Zana')}
        {kpi('Use 2+ services', d.kpis.multiProductPct == null ? '—' : `${Math.round((d.kpis.multiProductPct * d.kpis.everUsed) / 100)} of ${d.kpis.everUsed}`, 'Rides, orders, parcels')}
        {kpi('At high risk', d.kpis.atRiskTotal, `${d.kpis.atRiskReachable} can be messaged (opted in)`)}
      </div>
      <div className={box + ' mb-4 p-4'}><p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Customer segments</p>
        <div className="mb-3 flex h-4 w-full overflow-hidden rounded-full bg-slate-100">{Object.keys(SEG).map(k => d.segments[k] ? <div key={k} className={SEG[k].color} style={{ width: `${(d.segments[k] / total) * 100}%` }} title={`${SEG[k].label}: ${d.segments[k]}`} /> : null)}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{Object.keys(SEG).map(k => <button key={k} onClick={() => { setSeg(seg === k ? '' : k); setRisk(''); setPage(1); }} title={SEG[k].hint} className={`rounded-lg border p-2 text-left ${seg === k ? 'border-slate-900' : 'border-slate-200'}`}><span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"><span className={`h-2.5 w-2.5 rounded-full ${SEG[k].color}`} />{SEG[k].label}</span><span className="text-lg font-black text-slate-900">{d.segments[k]}</span></button>)}</div></div>
      <div className={box + ' mb-4 overflow-x-auto p-4'}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Do new customers come back? (share of each signup week active N weeks later)</p>
          <div className="flex gap-1">{[['', 'All'], ['RIDE', 'Rides'], ['ORDER', 'Orders'], ['DELIVERY', 'Parcels']].map(([k, l]) => <button key={k} onClick={() => setProduct(k)} className={`rounded-lg px-2.5 py-1 text-xs font-bold ${product === k ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-600'}`}>{l}</button>)}</div></div>
        <table className="w-full min-w-[480px] text-sm"><thead><tr className="text-left text-[11px] uppercase text-slate-500"><th className="py-1">Signed up (week of)</th><th>People</th>{[1, 2, 4, 8, 12].map(w => <th key={w}>Week {w}</th>)}</tr></thead>
          <tbody>{d.cohorts.map((c: any) => <tr key={c.week} className="border-t border-slate-100"><td className="py-1.5 font-semibold">{c.week}</td><td>{c.size}</td>{[1, 2, 4, 8, 12].map(w => <td key={w} className="px-1"><span className={`block rounded px-2 py-1 text-center text-xs font-bold ${heat(c[`w${w}`])}`}>{c[`w${w}`] == null ? 'not yet' : `${c[`w${w}`]}%`}</span></td>)}</tr>)}{d.cohorts.length === 0 && <tr><td colSpan={7} className="py-4 text-center text-sm text-slate-500">No signups in the last 12 weeks.</td></tr>}</tbody></table></div>
      <div className={box + ' mb-4 p-4'}><div className="mb-2 flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Customer levels: Member {d.tiers?.MEMBER ?? 0} · Silver {d.tiers?.SILVER ?? 0} · Gold {d.tiers?.GOLD ?? 0}</p><button onClick={() => setShowTiers(!showTiers)} className="text-xs font-bold text-blue-600">{showTiers ? 'Close' : 'Change rules'}</button></div>
        {showTiers && tc && <div><div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{[['silverMin', 'Silver from (orders in 90 days)'], ['goldMin', 'Gold from (orders in 90 days)'], ['silverMultiplier', 'Silver points multiplier'], ['goldMultiplier', 'Gold points multiplier'], ['monthlyBonusBudgetPoints', 'Monthly bonus budget (points)']].map(([k, l]) => <label key={k} className="text-xs text-slate-600">{l}<input type="number" step="0.05" value={tc[k]} onChange={e => setTc({ ...tc, [k]: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" /></label>)}</div>
          <button onClick={saveTiers} className="mt-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">Save</button> <span className="text-xs text-slate-600">{tmsg}</span>
          <p className="mt-1 text-[11px] text-slate-500">Silver and Gold earn extra Zana Points on every purchase until the monthly bonus budget is used (1 point = 50 RWF). Gold customers also get priority in support chats.</p></div>}</div>
      <div className={box + ' mb-4 p-4'}><p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Services used</p>
        <p className="text-sm text-slate-700">{Object.keys(PRODUCTS).map(k => `${PRODUCTS[k]}: ${d.byProduct[k]}`).join(' · ')}</p></div></>}
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <select value={risk} onChange={e => { setRisk(e.target.value); setSeg(''); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"><option value="HIGH">High risk</option><option value="MEDIUM">Medium risk</option><option value="">Any risk</option></select>
      <select value={seg} onChange={e => { setSeg(e.target.value); setPage(1); }} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"><option value="">Any segment</option>{Object.keys(SEG).map(k => <option key={k} value={k}>{SEG[k].label}</option>)}</select>
      <label className="flex items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={consent} onChange={e => { setConsent(e.target.checked); setPage(1); }} />Opted in to messages only</label>
      <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Search name or phone" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs" /></div>
    {!list ? <p className="p-6 text-center text-sm text-slate-500">Loading…</p> : <div className={box + ' overflow-x-auto'}><table className="w-full min-w-[760px] text-left text-sm">
      <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500">{['Customer', 'Segment', 'Risk', 'Why', 'Orders', 'Last active', 'Messages'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
      <tbody>{list.rows.map((r: any) => <tr key={r.userId} className="border-t border-slate-100"><td className="px-3 py-2"><p className="font-semibold text-slate-900">{r.name}</p><p className="text-[11px] text-slate-500">{r.phone}</p></td>
        <td className="px-3 text-xs">{SEG[r.segment]?.label}</td><td className="px-3"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${RISK[r.risk]}`}>{r.risk === 'NONE' ? 'Low' : r.risk === 'MEDIUM' ? 'Medium' : 'High'} · {r.riskScore}</span></td>
        <td className="max-w-xs px-3 text-xs text-slate-600">{r.reasons.join('. ') || '—'}</td><td className="px-3">{r.orders}</td><td className="px-3 text-xs text-slate-500">{r.lastAt ? `${stamp(r.lastAt)} (${r.recencyDays} d ago)` : '—'}</td>
        <td className="px-3 text-xs">{r.marketingConsent ? 'Opted in' : 'Not opted in'}</td></tr>)}
        {list.rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-sm text-slate-500">Nobody matches.</td></tr>}</tbody></table>
      <div className="flex items-center justify-between border-t border-slate-100 p-2 text-xs text-slate-500"><span>{list.total} customers</span><span className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage(page - 1)} className="font-bold disabled:opacity-30">Previous</button><button disabled={page * 50 >= list.total} onClick={() => setPage(page + 1)} className="font-bold disabled:opacity-30">Next</button></span></div></div>}
  </>;
}
