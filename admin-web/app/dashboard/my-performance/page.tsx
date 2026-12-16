'use client';

import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { api } from '../../../lib/api/client';
import { PERIODS, RULE_LABELS, TYPE_LABELS, dur, fmtKpi, hours, stamp } from '../../../components/perf';

const box = 'rounded-xl border border-slate-200 bg-white p-4';
export default function MyPerformancePage() {
  const [period, setPeriod] = useState('week'); const [d, setD] = useState<any>(null); const [err, setErr] = useState('');
  const [dispute, setDispute] = useState<string | null>(null); const [reason, setReason] = useState(''); const [dmsg, setDmsg] = useState('');
  const load = () => { setD(null); setErr(''); api.get<any>(`/admin/performance/my?period=${period}`).then(setD).catch(() => setErr('Could not load your figures.')); };
  useEffect(load, [period]);
  const send = async (chatId: string) => { setDmsg(''); try { await api.post('/admin/performance/my/disputes', { chatId, reason }); setDispute(null); setReason(''); setDmsg('Sent. An admin will decide.'); load(); } catch { setDmsg('Could not send. Say what was unfair in at least 10 characters.'); } };
  const me = d?.me;
  const card = (label: string, value: any, hint?: string) => <div className={box}><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 text-2xl font-black text-slate-900">{value ?? '—'}</p>{hint && <p className="text-[11px] text-slate-500">{hint}</p>}</div>;
  return <>
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><h1 className="text-xl font-black text-slate-900">My performance</h1><p className="text-sm text-slate-500">Your points, reply speed, ratings and time on the job. Only you and the admins see this.</p></div>
      <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1">{PERIODS.map(([k, l]) => <button key={k} onClick={() => setPeriod(k)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${period === k ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{l}</button>)}</div></div>
    {err && <p className="mb-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
    {d?.lastWinner && <div className={box + ' mb-4 flex items-center gap-3'}><Trophy className="text-amber-500" size={26} /><p className="text-sm text-slate-700">{d.lastWinner.mine ? <b>You were CSR of the week for the week of {d.lastWinner.weekStart}. Well done!</b> : <>CSR of the week for the week of {d.lastWinner.weekStart}: <b>{d.lastWinner.name}</b></>}</p></div>}
    {!d ? <p className="p-8 text-center text-sm text-slate-500">Loading…</p> : <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {card('Points', me?.points ?? 0, d.weekRank ? `Rank ${d.weekRank} this week` : undefined)}
        {card('Chats resolved', me?.resolved ?? 0)}
        {card('Average first reply', dur(me?.avgFirstReplySeconds), me?.firstReplyOnTimePct == null ? undefined : `${me.firstReplyOnTimePct}% within target`)}
        {card('Average rating', me?.avgRating ? `${me.avgRating}★` : '—', `${me?.ratings ?? 0} rated`)}
        {card('Time resolving', dur(me?.avgResolveSeconds), me?.resolveOnTimePct == null ? undefined : `${me.resolveOnTimePct}% within target`)}
        {card('Active time', hours(me?.activeSeconds), `${me?.daysActive ?? 0} days · ${me?.sessions ?? 0} sessions`)}
        {card('Requests answered', me?.requestsAnswered ?? 0, me?.avgClaimSeconds != null ? `picked up in ${dur(me.avgClaimSeconds)}` : undefined)}
        {card('Fixes made', me?.fixes ?? 0, me?.lastSeenAt ? `Last seen ${stamp(me.lastSeenAt)}` : undefined)}
      </div>
      <div className="mb-4 grid gap-3 lg:grid-cols-2">
        <div className={box}><div className="mb-2 flex items-center justify-between"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">My scorecard{me?.typeRank ? ` · rank ${me.typeRank} of ${me.typeSize} in ${TYPE_LABELS[me.accessRole] ?? 'my team'}` : ''}</p>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${me?.gate?.eligible === false ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>{me?.gate?.eligible === false ? 'Below quality gates' : 'Meets quality gates'}</span></div>
          <p className="mb-2 text-3xl font-black text-slate-900">{me?.score ?? '—'}<span className="ml-1 text-sm font-semibold text-slate-500">/ 100</span></p>
          {me?.gate?.failed?.length > 0 && <ul className="mb-2 list-disc pl-5 text-xs text-red-700">{me.gate.failed.map((f: string) => <li key={f}>{f}</li>)}</ul>}
          <table className="w-full text-sm"><tbody>{(me?.kpis ?? []).map((k: any) => <tr key={k.key} className="border-t border-slate-100 first:border-0"><td className="py-1.5 text-slate-700">{k.label}</td><td className="py-1.5 text-right font-bold text-slate-900">{fmtKpi(k)}</td></tr>)}</tbody></table>
          <p className="mt-2 text-[11px] text-slate-500">Bonuses need the quality gates to be met; speed alone is not enough. The score is only compared with people in your own team.</p></div>
        <div className={box}><p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">Low ratings in the last 30 days</p>
          {(d.disputes ?? []).length === 0 ? <p className="text-sm text-slate-500">None. Nothing to dispute.</p> : <ul className="space-y-2">{d.disputes.map((c: any) => <li key={c.id} className="rounded-lg bg-slate-50 p-2 text-xs"><p className="font-semibold text-slate-800">{c.topic || c.category} · {c.csatScore}/5 <span className="font-normal text-slate-500">{stamp(c.csatAt)}</span></p>{c.csatComment && <p className="text-slate-600">“{c.csatComment}”</p>}
            {c.dispute ? <p className="mt-1 font-semibold text-slate-700">Dispute: {c.dispute.status === 'PENDING' ? 'waiting for an admin' : c.dispute.status === 'UPHELD' ? 'accepted, rating set aside' : 'not accepted'}{c.dispute.note ? ` (${c.dispute.note})` : ''}</p>
              : dispute === c.id ? <div className="mt-1 space-y-1"><textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="What was unfair about this rating?" className="w-full rounded border border-slate-300 bg-white p-2" /><div className="flex gap-2"><button onClick={() => send(c.id)} className="rounded-lg bg-slate-900 px-3 py-1.5 font-bold text-white">Send</button><button onClick={() => setDispute(null)} className="font-semibold text-slate-500">Cancel</button></div></div>
              : <button onClick={() => { setDispute(c.id); setReason(''); }} className="mt-1 font-bold text-blue-600">Dispute this rating</button>}</li>)}</ul>}
          {dmsg && <p className="mt-2 text-xs text-slate-600">{dmsg}</p>}</div></div>
      <div className={box + ' max-w-xl'}><p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">How points work</p>
        <table className="w-full text-sm"><tbody>{Object.keys(RULE_LABELS).map(k => <tr key={k} className="border-t border-slate-100 first:border-0"><td className="py-1.5 text-slate-700">{RULE_LABELS[k]}</td><td className={`py-1.5 text-right font-bold ${d.rules[k] < 0 ? 'text-red-600' : 'text-slate-900'}`}>{d.rules[k] > 0 ? '+' : ''}{d.rules[k]}</td></tr>)}</tbody></table>
        <p className="mt-2 text-[11px] text-slate-500">CSR of the week goes to the person with the most points, needing at least 5 resolved chats and 3 ratings in the week.</p></div></>}
  </>;
}
