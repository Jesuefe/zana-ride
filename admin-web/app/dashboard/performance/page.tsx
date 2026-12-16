'use client';

import { useEffect, useMemo, useState } from 'react';
import { Trophy } from 'lucide-react';
import { api } from '../../../lib/api/client';
import { PERIODS, RULE_LABELS, clock, dur, hours, stamp } from '../../../components/perf';

const box = 'rounded-xl border border-slate-200 bg-white';
const today = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);

function Drawer({ row, period, date, onClose }: { row: any; period: string; date: string; onClose: () => void }) {
  const [d, setD] = useState<any>(null);
  useEffect(() => { api.get<any>(`/admin/performance/staff/${row.userId}?period=${period}&date=${date}`).then(setD).catch(() => setD({ days: [], sessions: [], chats: [] })); }, [row.userId, period, date]);
  return <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose}>
    <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-5" onClick={e => e.stopPropagation()}>
      <div className="mb-3 flex items-start justify-between"><div><h2 className="text-lg font-black text-slate-900">{row.name}</h2><p className="text-xs text-slate-500">{row.jobTitle ?? row.accessRole ?? 'Staff'} · {d?.range?.label ?? ''}</p></div><button onClick={onClose} className="text-sm font-semibold text-slate-500">Close</button></div>
      {!d ? <p className="text-sm text-slate-500">Loading…</p> : <div className="space-y-5">
        <section><h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Days on the job</h3>
          {d.days.length === 0 ? <p className="text-sm text-slate-500">No recorded activity.</p> : <table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase text-slate-500"><th className="py-1">Day</th><th>First seen</th><th>Last seen</th><th>Active</th></tr></thead><tbody>{d.days.map((x: any) => <tr key={x.day} className="border-t border-slate-100"><td className="py-1.5">{x.day}</td><td>{clock(x.firstSeenAt)}</td><td>{clock(x.lastSeenAt)}</td><td className="font-semibold">{hours(x.activeSeconds)}</td></tr>)}</tbody></table>}</section>
        <section><h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Sessions</h3>
          {d.sessions.length === 0 ? <p className="text-sm text-slate-500">None in this range.</p> : <ul className="space-y-1 text-xs">{d.sessions.map((x: any, i: number) => <li key={i} className="flex justify-between gap-2 rounded bg-slate-50 p-2"><span>{stamp(x.startedAt)} → {x.endedAt ? stamp(x.endedAt) : 'still open'}</span><span className="text-slate-500">{x.endReason ? x.endReason.toLowerCase() : ''}</span></li>)}</ul>}</section>
        <section><h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Chats resolved</h3>
          {d.chats.length === 0 ? <p className="text-sm text-slate-500">None in this range.</p> : <ul className="space-y-1.5">{d.chats.map((c: any) => <li key={c.id} className="rounded bg-slate-50 p-2 text-xs"><p className="font-semibold text-slate-800">{c.topic || c.category} <span className="font-normal text-slate-500">· resolved {stamp(c.resolvedAt)}</span></p><p className="text-slate-600">First reply {dur(c.firstReplySeconds)} · resolved in {dur(c.resolveSeconds)}{c.reopenCount ? ` · reopened ${c.reopenCount}×` : ''}</p>{c.csatScore && <p className="text-emerald-700">Rated {c.csatScore}/5{c.csatComment ? `: ${c.csatComment}` : ''}</p>}</li>)}</ul>}</section>
      </div>}
    </div></div>;
}

export default function PerformancePage() {
  const [period, setPeriod] = useState('week'); const [date, setDate] = useState(today());
  const [data, setData] = useState<any>(null); const [err, setErr] = useState(''); const [sel, setSel] = useState<any>(null);
  const [showRules, setShowRules] = useState(false); const [rules, setRules] = useState<any>(null); const [msg, setMsg] = useState('');
  const load = () => { setData(null); setErr(''); api.get<any>(`/admin/performance/overview?period=${period}&date=${date}`).then(d => { setData(d); setRules(d.rules); }).catch(() => setErr('Could not load staff performance.')); };
  useEffect(load, [period, date]);
  const rows = useMemo(() => (data?.rows ?? []) as any[], [data]);
  const csv = () => {
    const head = ['Name', 'Role', 'Points', 'Resolved', 'Avg first reply (s)', 'First reply on time %', 'Avg resolve (s)', 'Resolved on time %', 'Avg rating', 'Ratings', 'Reopened', 'Requests answered', 'Fixes', 'Active hours', 'Days active', 'Sessions'];
    const lines = rows.map(r => [r.name, r.jobTitle ?? r.accessRole ?? '', r.points, r.resolved, r.avgFirstReplySeconds ?? '', r.firstReplyOnTimePct ?? '', r.avgResolveSeconds ?? '', r.resolveOnTimePct ?? '', r.avgRating ?? '', r.ratings, r.reopened, r.requestsAnswered, r.fixes, (r.activeSeconds / 3600).toFixed(2), r.daysActive, r.sessions]);
    const text = [head, ...lines].map(l => l.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = `staff-performance-${data.range.start}-${period}.csv`; a.click();
  };
  const saveRules = async () => { setMsg(''); try { setRules(await api.put('/admin/performance/rules', rules)); setMsg('Point rules saved. They apply to every period from now on.'); load(); } catch { setMsg('Could not save the rules.'); } };
  const leader = data?.thisWeekLeader;
  return <>
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div><h1 className="text-xl font-black text-slate-900">Staff performance</h1><p className="text-sm text-slate-500">Reply speed, ratings, points and time on the job for every staff member.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1">{PERIODS.map(([k, l]) => <button key={k} onClick={() => setPeriod(k)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${period === k ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{l}</button>)}</div>
        <input type="date" value={date} max={today()} onChange={e => e.target.value && setDate(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs" />
        <button onClick={csv} disabled={!rows.length} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40">Export CSV</button>
        <button onClick={() => setShowRules(!showRules)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700">Point rules</button>
      </div></div>
    {err && <p className="mb-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
    {showRules && rules && <div className={box + ' mb-4 p-4'}><p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Points</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{Object.keys(RULE_LABELS).map(k => <label key={k} className="text-xs text-slate-600">{RULE_LABELS[k]}<input type="number" min={-100} max={100} value={rules[k]} onChange={e => setRules({ ...rules, [k]: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" /></label>)}</div>
      <div className="mt-3 flex items-center gap-3"><button onClick={saveRules} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">Save rules</button>{msg && <span className="text-xs text-slate-600">{msg}</span>}</div>
      <p className="mt-2 text-[11px] text-slate-500">Targets for first reply and resolve time come from Support → Team & rules. Changes are recorded in the audit log.</p></div>}
    <div className="mb-4 grid gap-3 lg:grid-cols-3">
      <div className={box + ' flex items-center gap-3 p-4 lg:col-span-2'}><Trophy className="shrink-0 text-amber-500" size={30} />
        <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">CSR of the week, so far</p>
          {leader ? <p className="text-base font-black text-slate-900">{leader.name} <span className="text-sm font-semibold text-slate-500">· {leader.points} points · {leader.avgRating ?? '—'}★ · first reply {dur(leader.avgFirstReplySeconds)}</span></p>
            : <p className="text-sm text-slate-600">Nobody qualifies yet. A person needs {data?.csrNeeds?.resolved ?? 5} resolved chats and {data?.csrNeeds?.ratings ?? 3} ratings in the week.</p>}</div></div>
      <div className={box + ' p-4'}><p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">Past winners</p>
        {data?.history?.length ? <ul className="space-y-0.5 text-xs">{data.history.slice(0, 4).map((h: any) => <li key={h.id} className="flex justify-between"><span className="font-semibold text-slate-800">{h.name}</span><span className="text-slate-500">week of {h.weekStart} · {h.points} pts</span></li>)}</ul> : <p className="text-xs text-slate-500">The first winner is chosen when the week ends.</p>}</div>
    </div>
    {!data ? <p className="p-8 text-center text-sm text-slate-500">Loading…</p> : rows.length === 0 ? <p className={box + ' p-8 text-center text-sm text-slate-500'}>No staff yet.</p> :
      <div className={box + ' overflow-x-auto'}><table className="w-full min-w-[1100px] text-left text-sm">
        <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500">{['Name', 'Points', 'Resolved', 'First reply', 'On time', 'Resolve time', 'Rating', 'Reopened', 'Requests', 'Fixes', 'Active', 'Days', 'Last seen'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.userId} onClick={() => setSel(r)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
          <td className="px-3 py-2"><p className="font-semibold text-slate-900">{i === 0 && r.points > 0 ? '🏆 ' : ''}{r.name}</p><p className="text-[11px] text-slate-500">{r.jobTitle ?? r.accessRole ?? ''}{r.active === false ? ' · inactive' : ''}</p></td>
          <td className="px-3 font-black text-slate-900">{r.points}</td><td className="px-3">{r.resolved}</td><td className="px-3">{dur(r.avgFirstReplySeconds)}</td><td className="px-3">{r.firstReplyOnTimePct == null ? '—' : `${r.firstReplyOnTimePct}%`}</td>
          <td className="px-3">{dur(r.avgResolveSeconds)}</td><td className="px-3">{r.avgRating ? `${r.avgRating}★ (${r.ratings})` : '—'}</td><td className="px-3">{r.reopened || '—'}</td>
          <td className="px-3">{r.requestsAnswered || '—'}</td><td className="px-3">{r.fixes || '—'}</td><td className="px-3 font-semibold">{hours(r.activeSeconds)}</td><td className="px-3">{r.daysActive || '—'}</td><td className="px-3 text-xs text-slate-500">{stamp(r.lastSeenAt)}</td></tr>)}</tbody></table></div>}
    {sel && <Drawer row={sel} period={period} date={date} onClose={() => setSel(null)} />}
  </>;
}
