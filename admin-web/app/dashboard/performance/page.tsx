'use client';

import { useEffect, useMemo, useState } from 'react';
import { Trophy } from 'lucide-react';
import { api } from '../../../lib/api/client';
import { GATE_LABELS, PERIODS, RULE_LABELS, TYPE_LABELS, clock, dur, fmtKpi, hours, stamp } from '../../../components/perf';

const box = 'rounded-xl border border-slate-200 bg-white';
const today = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);


function QaBox({ row, date }: { row: any; date: string }) {
  const [s, setS] = useState<any>(null); const [msg, setMsg] = useState(''); const [open, setOpen] = useState<string | null>(null);
  const [score, setScore] = useState(4); const [notes, setNotes] = useState('');
  const load = () => api.get<any>(`/admin/performance/qa/sample?agentId=${row.userId}&date=${date}`).then(setS).catch(() => setMsg('Could not load the sample.'));
  const save = async (chatId: string) => { setMsg(''); try { await api.post('/admin/performance/qa/review', { chatId, score, notes }); setOpen(null); setNotes(''); setMsg('Review saved.'); load(); } catch { setMsg('Could not save the review.'); } };
  return <section><h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Quality review (5 chats a week)</h3>
    {!s ? <button onClick={load} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700">Pick this week&apos;s sample</button> : <>
      <p className="mb-1 text-xs text-slate-500">{s.week}: {s.reviewed} of {s.target} reviewed{s.chats.length === 0 ? ' · nothing left to review' : ''}</p>
      <ul className="space-y-1.5">{s.chats.map((c: any) => <li key={c.id} className="rounded bg-slate-50 p-2 text-xs">
        <button onClick={() => setOpen(open === c.id ? null : c.id)} className="w-full text-left font-semibold text-slate-800">{c.topic || c.category} <span className="font-normal text-slate-500">· {stamp(c.resolvedAt)}{c.csatScore ? ` · rated ${c.csatScore}/5` : ''}</span></button>
        {open === c.id && <div className="mt-2 space-y-2"><div className="max-h-48 space-y-1 overflow-y-auto rounded border border-slate-200 bg-white p-2">{c.messages.map((m: any, i: number) => <p key={i}><b className="text-slate-600">{m.sender}:</b> {m.text}</p>)}</div>
          <label className="block text-slate-600">Score (1 = poor, 5 = excellent)<select value={score} onChange={e => setScore(Number(e.target.value))} className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1">{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes for the agent (tone, accuracy, following the process)" className="w-full rounded border border-slate-300 bg-white p-2" rows={2} />
          <button onClick={() => save(c.id)} className="rounded-lg bg-slate-900 px-3 py-1.5 font-bold text-white">Save review</button></div>}</li>)}</ul></>}
    {msg && <p className="mt-1 text-xs text-slate-600">{msg}</p>}</section>;
}

function Disputes({ onChanged }: { onChanged: () => void }) {
  const [list, setList] = useState<any[] | null>(null); const [msg, setMsg] = useState('');
  const load = () => api.get<any[]>('/admin/performance/disputes?status=PENDING').then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const decide = async (id: string, decision: string) => { setMsg(''); try { await api.put(`/admin/performance/disputes/${id}`, { decision }); load(); onChanged(); } catch { setMsg('Could not save the decision.'); } };
  if (!list || list.length === 0) return null;
  return <div className={box + ' mb-4 p-4'}><p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Rating disputes waiting for you ({list.length})</p>
    <ul className="space-y-2">{list.map(d => <li key={d.id} className="rounded-lg bg-slate-50 p-3 text-sm"><p className="font-semibold text-slate-900">{d.staffName} <span className="font-normal text-slate-500">· chat “{d.chat?.topic ?? 'support'}” rated {d.chat?.csatScore}/5{d.chat?.csatComment ? `: ${d.chat.csatComment}` : ''}</span></p>
      <p className="mt-1 text-slate-700">{d.reason}</p>
      <div className="mt-2 flex gap-2"><button onClick={() => decide(d.id, 'UPHELD')} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">Set the rating aside</button><button onClick={() => decide(d.id, 'REJECTED')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700">Keep the rating</button></div></li>)}</ul>
    {msg && <p className="mt-2 text-xs text-red-600">{msg}</p>}</div>;
}

function Drawer({ row, period, date, onClose }: { row: any; period: string; date: string; onClose: () => void }) {
  const [d, setD] = useState<any>(null);
  useEffect(() => { api.get<any>(`/admin/performance/staff/${row.userId}?period=${period}&date=${date}`).then(setD).catch(() => setD({ days: [], sessions: [], chats: [] })); }, [row.userId, period, date]);
  return <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose}>
    <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-5" onClick={e => e.stopPropagation()}>
      <div className="mb-3 flex items-start justify-between"><div><h2 className="text-lg font-black text-slate-900">{row.name}</h2><p className="text-xs text-slate-500">{row.jobTitle ?? row.accessRole ?? 'Staff'} · {d?.range?.label ?? ''}</p></div><button onClick={onClose} className="text-sm font-semibold text-slate-500">Close</button></div>
      {!d ? <p className="text-sm text-slate-500">Loading…</p> : <div className="space-y-5">
        <section><h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Scorecard{row.typeRank ? ` · rank ${row.typeRank} of ${row.typeSize} in ${TYPE_LABELS[row.accessRole] ?? 'their team'}` : ''}</h3>
          <div className="mb-2 flex items-center gap-2 text-sm"><span className="text-2xl font-black text-slate-900">{row.score ?? '—'}</span><span className="text-xs text-slate-500">out of 100</span>
            <span className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold ${row.gate?.eligible ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{row.gate?.eligible ? 'Meets quality gates' : 'Below quality gates'}</span></div>
          {row.gate?.failed?.length > 0 && <ul className="mb-2 list-disc pl-5 text-xs text-red-700">{row.gate.failed.map((f: string) => <li key={f}>{f}</li>)}</ul>}
          <table className="w-full text-sm"><tbody>{(row.kpis ?? []).map((k: any) => <tr key={k.key} className="border-t border-slate-100"><td className="py-1.5 text-slate-700">{k.label}</td><td className="py-1.5 text-right font-bold text-slate-900">{fmtKpi(k)}</td></tr>)}</tbody></table></section>
        {row.accessRole === 'CUSTOMER_SUPPORT' && <QaBox row={row} date={date} />}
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
  const [type, setType] = useState('ALL'); const [gates, setGates] = useState<any>(null);
  const [showRules, setShowRules] = useState(false); const [rules, setRules] = useState<any>(null); const [msg, setMsg] = useState('');
  const load = () => { setData(null); setErr(''); api.get<any>(`/admin/performance/overview?period=${period}&date=${date}`).then(d => { setData(d); setRules(d.rules); setGates(d.gates); }).catch(() => setErr('Could not load staff performance.')); };
  useEffect(load, [period, date]);
  const allRows = useMemo(() => (data?.rows ?? []) as any[], [data]);
  const types = useMemo(() => [...new Set(allRows.map(r => r.accessRole).filter(Boolean))] as string[], [allRows]);
  const rows = useMemo(() => (type === 'ALL' ? allRows : allRows.filter(r => r.accessRole === type)), [allRows, type]);
  const kpiCols = useMemo(() => { const seen = new Map<string, any>(); for (const r of rows) for (const k of r.kpis ?? []) if (!seen.has(k.key)) seen.set(k.key, k); return [...seen.values()]; }, [rows]);
  const supportView = type === 'ALL' || type === 'CUSTOMER_SUPPORT';
  const csv = () => {
    const head = ['Name', 'Role', 'Score', 'Quality gates', 'Points', 'Resolved', 'Avg first reply (s)', 'First reply on time %', 'Avg resolve (s)', 'Resolved on time %', 'Avg rating', 'Ratings', 'Reopened', 'Requests answered', 'Fixes', 'Active hours', 'Days active', 'Sessions'];
    const lines = rows.map(r => [r.name, r.jobTitle ?? r.accessRole ?? '', r.score ?? '', r.gate?.eligible ? 'Met' : `Below: ${(r.gate?.failed ?? []).join('; ')}`, r.points, r.resolved, r.avgFirstReplySeconds ?? '', r.firstReplyOnTimePct ?? '', r.avgResolveSeconds ?? '', r.resolveOnTimePct ?? '', r.avgRating ?? '', r.ratings, r.reopened, r.requestsAnswered, r.fixes, (r.activeSeconds / 3600).toFixed(2), r.daysActive, r.sessions]);
    const text = [head, ...lines].map(l => l.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = `staff-performance-${data.range.start}-${period}.csv`; a.click();
  };
  const saveRules = async () => { setMsg(''); try { setRules(await api.put('/admin/performance/rules', rules)); setMsg('Point rules saved. They apply to every period from now on.'); load(); } catch { setMsg('Could not save the rules.'); } };
  const saveGates = async () => { setMsg(''); try { setGates(await api.put('/admin/performance/gates', gates)); setMsg('Quality gates saved.'); load(); } catch { setMsg('Could not save the gates.'); } };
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
      <p className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-slate-500">Quality gates for bonuses</p>
      {gates && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{Object.keys(GATE_LABELS).map(k => <label key={k} className="text-xs text-slate-600">{GATE_LABELS[k]}<input type="number" min={0} max={100} step={k === 'minRating' ? 0.1 : 1} value={gates[k]} onChange={e => setGates({ ...gates, [k]: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" /></label>)}</div>}
      <div className="mt-3"><button onClick={saveGates} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">Save gates</button></div>
      <p className="mt-2 text-[11px] text-slate-500">A person who misses a gate is marked &quot;below quality gates&quot;; speed alone never earns a bonus. A gate only applies once there are enough cases behind it. Targets for first reply and resolve time come from Support → Team & rules. Changes are recorded in the audit log.</p></div>}
    <div className="mb-4 grid gap-3 lg:grid-cols-3">
      <div className={box + ' flex items-center gap-3 p-4 lg:col-span-2'}><Trophy className="shrink-0 text-amber-500" size={30} />
        <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">CSR of the week, so far</p>
          {leader ? <p className="text-base font-black text-slate-900">{leader.name} <span className="text-sm font-semibold text-slate-500">· {leader.points} points · {leader.avgRating ?? '—'}★ · first reply {dur(leader.avgFirstReplySeconds)}</span></p>
            : <p className="text-sm text-slate-600">Nobody qualifies yet. A person needs {data?.csrNeeds?.resolved ?? 5} resolved chats and {data?.csrNeeds?.ratings ?? 3} ratings in the week.</p>}</div></div>
      <div className={box + ' p-4'}><p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">Past winners</p>
        {data?.history?.length ? <ul className="space-y-0.5 text-xs">{data.history.slice(0, 4).map((h: any) => <li key={h.id} className="flex justify-between"><span className="font-semibold text-slate-800">{h.name}</span><span className="text-slate-500">week of {h.weekStart} · {h.points} pts</span></li>)}</ul> : <p className="text-xs text-slate-500">The first winner is chosen when the week ends.</p>}</div>
    </div>
    <Disputes onChanged={load} />
    {types.length > 1 && <div className="mb-3 flex flex-wrap gap-1">{['ALL', ...types].map(t => <button key={t} onClick={() => setType(t)} className={`rounded-full border px-3 py-1 text-xs font-bold ${type === t ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-600'}`}>{t === 'ALL' ? 'Everyone' : TYPE_LABELS[t] ?? t}</button>)}</div>}
    {!data ? <p className="p-8 text-center text-sm text-slate-500">Loading…</p> : rows.length === 0 ? <p className={box + ' p-8 text-center text-sm text-slate-500'}>No staff yet.</p> :
      <div className={box + ' overflow-x-auto'}><table className="w-full min-w-[900px] text-left text-sm">
        <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500">{['Name', 'Score', 'Gates', ...(supportView ? ['Points', 'Resolved', 'First reply', 'On time', 'Resolve time', 'Rating', 'Reopened'] : kpiCols.map((k: any) => k.label)), 'Active', 'Days', 'Last seen'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.userId} onClick={() => setSel(r)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
          <td className="px-3 py-2"><p className="font-semibold text-slate-900">{i === 0 && r.points > 0 ? '🏆 ' : ''}{r.name}</p><p className="text-[11px] text-slate-500">{r.jobTitle ?? r.accessRole ?? ''}{r.active === false ? ' · inactive' : ''}</p></td>
          <td className="px-3 font-black text-slate-900">{r.score ?? '—'}{r.typeRank ? <span className="ml-1 text-[10px] font-semibold text-slate-400">#{r.typeRank}</span> : null}</td>
          <td className="px-3" title={r.gate?.failed?.join('; ') ?? ''}><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.gate?.eligible ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{r.gate?.eligible ? 'Met' : 'Below'}</span></td>
          {supportView ? <><td className="px-3 font-black text-slate-900">{r.points}</td><td className="px-3">{r.resolved}</td><td className="px-3">{dur(r.avgFirstReplySeconds)}</td><td className="px-3">{r.firstReplyOnTimePct == null ? '—' : `${r.firstReplyOnTimePct}%`}</td>
          <td className="px-3">{dur(r.avgResolveSeconds)}</td><td className="px-3">{r.avgRating ? `${r.avgRating}★ (${r.ratings})` : '—'}</td><td className="px-3">{r.reopened || '—'}</td></> : kpiCols.map((c: any) => { const k = (r.kpis ?? []).find((x: any) => x.key === c.key); return <td key={c.key} className="px-3">{k ? fmtKpi(k) : '—'}</td>; })}
          <td className="px-3 font-semibold">{hours(r.activeSeconds)}</td><td className="px-3">{r.daysActive || '—'}</td><td className="px-3 text-xs text-slate-500">{stamp(r.lastSeenAt)}</td></tr>)}</tbody></table></div>}
    {sel && <Drawer row={sel} period={period} date={date} onClose={() => setSel(null)} />}
  </>;
}
