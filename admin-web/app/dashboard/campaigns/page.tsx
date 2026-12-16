'use client';

import { useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';

const box = 'rounded-xl border border-slate-200 bg-white';
const PILL: Record<string, string> = { ACTIVE: 'bg-emerald-100 text-emerald-700', DRAFT: 'bg-slate-100 text-slate-600', PAUSED: 'bg-amber-100 text-amber-700' };
const CFG: [string, string][] = [['quietStartHour', 'Quiet hours start (hour, Kigali)'], ['quietEndHour', 'Quiet hours end (hour)'], ['weeklyCap', 'Max messages per customer per week'], ['maxPerRun', 'Max messages per 15-minute run'], ['smsCostRwf', 'SMS cost per message (RWF)'], ['monthlySmsBudgetRwf', 'Monthly SMS budget (RWF)']];

function Card({ c, onChanged }: { c: any; onChanged: () => void }) {
  const [edit, setEdit] = useState(false); const [f, setF] = useState({ name: c.name, title: c.title, body: c.body, promoCode: c.promoCode ?? '', controlPct: c.controlPct });
  const [msg, setMsg] = useState(''); const [pv, setPv] = useState<any>(null);
  const run = async (fn: () => Promise<any>, ok: string) => { setMsg(''); try { await fn(); setMsg(ok); onChanged(); } catch (e: any) { setMsg(e?.message && String(e.message).length < 160 ? String(e.message) : 'That did not work. Check the details and try again.'); } };
  const s = c.stats;
  return <div className={box + ' p-4'}>
    <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-base font-black text-slate-900">{c.name} <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${PILL[c.status]}`}>{c.status === 'ACTIVE' ? 'Running' : c.status === 'PAUSED' ? 'Paused' : 'Draft'}</span></p><p className="text-xs text-slate-500">{c.label} · {c.channel === 'SMS' ? 'SMS' : 'Push notification'} · {c.controlPct}% held back as a comparison group</p></div>
      <div className="flex flex-wrap gap-2">
        {c.status !== 'ACTIVE' ? <button onClick={() => run(() => api.put(`/admin/retention/campaigns/${c.id}`, { status: 'ACTIVE' }), 'Started. It checks every 15 minutes.')} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">Start</button> : <button onClick={() => run(() => api.put(`/admin/retention/campaigns/${c.id}`, { status: 'PAUSED' }), 'Paused.')} className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white">Pause</button>}
        <button onClick={() => { api.get<any>(`/admin/retention/campaigns/${c.id}/preview`).then(setPv).catch(() => setMsg('Could not load the preview.')); }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700">Who gets it now?</button>
        {c.channel === 'PUSH' && <button onClick={() => run(async () => { const r: any = await api.post(`/admin/retention/campaigns/${c.id}/test-send`, {}); if (!r.sent) throw new Error('No device of yours has the app with notifications on.'); }, 'Test sent to your own phone.')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700">Send me a test</button>}
        <button onClick={() => setEdit(!edit)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700">{edit ? 'Close' : 'Edit'}</button></div></div>
    <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm text-slate-700"><b>{c.title}</b><br />{c.body}{c.promoCode ? <span className="mt-1 block text-xs text-slate-500">Offer code: {c.promoCode}</span> : null}</p>
    <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
      {[['Messages sent', s.sent], ['Could not reach', s.unreachable], ['Messaged came back', s.test.ratePct == null ? '—' : `${s.test.ratePct}% (${s.test.converted}/${s.test.n})`], ['Held back came back', s.control.ratePct == null ? '—' : `${s.control.ratePct}% (${s.control.converted}/${s.control.n})`], ['Real effect', s.lift == null ? 'Not enough data yet' : `${s.lift > 0 ? '+' : ''}${s.lift} points`]].map(([l, v]) => <div key={String(l)} className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] font-bold uppercase text-slate-500">{l}</p><p className="text-sm font-black text-slate-900">{v}</p></div>)}</div>
    <p className="mt-1 text-[11px] text-slate-500">&quot;Came back&quot; means a completed ride or order within {s.windowDays} days of the message. The real effect is the messaged group minus the held-back group.</p>
    {pv && <p className="mt-2 rounded-lg bg-blue-50 p-2 text-xs text-blue-900">{pv.eligibleNow} customers would get this right now{pv.sample.length ? ` (for example ${pv.sample.map((x: any) => x.name).join(', ')})` : ''}. Example text: “{pv.example}”</p>}
    {edit && <div className="mt-3 space-y-2">
      <input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" placeholder="Name" />
      <input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" placeholder="Title" />
      <textarea value={f.body} onChange={e => setF({ ...f, body: e.target.value })} rows={3} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" placeholder="Message. {name} and {code} are filled in for each customer." />
      <div className="flex flex-wrap gap-2"><input value={f.promoCode} onChange={e => setF({ ...f, promoCode: e.target.value.toUpperCase() })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" placeholder="Promo code (optional)" />
        <label className="flex items-center gap-1 text-xs text-slate-600">Held back %<input type="number" min={0} max={50} value={f.controlPct} onChange={e => setF({ ...f, controlPct: Number(e.target.value) })} className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" /></label></div>
      <button onClick={() => run(() => api.put(`/admin/retention/campaigns/${c.id}`, { ...f, promoCode: f.promoCode || '' }), 'Saved.')} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">Save</button>
      <p className="text-[11px] text-slate-500">An offer code needs a maximum number of uses on the promo code itself. That is the spending limit.</p></div>}
    {msg && <p className="mt-2 text-xs text-slate-700">{msg}</p>}
  </div>;
}

export default function CampaignsPage() {
  const [list, setList] = useState<any[] | null>(null); const [cfg, setCfg] = useState<any>(null); const [showCfg, setShowCfg] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const load = () => { api.get<any[]>('/admin/retention/campaigns').then(setList).catch(() => setErr('Could not load campaigns.')); api.get<any>('/admin/retention/campaigns/config').then(setCfg).catch(() => undefined); };
  useEffect(load, []);
  const starters = async () => { setMsg(''); try { const r: any = await api.post('/admin/retention/campaigns/starters', {}); setMsg(r.created ? `${r.created} starter messages added as drafts. Check the text, then start them.` : 'You already have a campaign for every kind.'); load(); } catch { setMsg('Could not add the starters.'); } };
  const saveCfg = async () => { setMsg(''); try { setCfg(await api.put('/admin/retention/campaigns/config', cfg)); setMsg('Settings saved.'); } catch { setMsg('Could not save the settings.'); } };
  return <>
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><h1 className="text-xl font-black text-slate-900">Retention campaigns</h1><p className="text-sm text-slate-500">Messages that bring customers back. Only customers who opted in get them, never at night, and a share of each group is held back to prove the message works.</p></div>
      <div className="flex gap-2"><button onClick={starters} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">Add the starter set</button><button onClick={() => setShowCfg(!showCfg)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700">Safety settings</button></div></div>
    {msg && <p className="mb-3 rounded-lg bg-blue-50 p-2 text-sm text-blue-900">{msg}</p>}{err && <p className="mb-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
    {showCfg && cfg && <div className={box + ' mb-4 p-4'}><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{CFG.map(([k, l]) => <label key={k} className="text-xs text-slate-600">{l}<input type="number" value={cfg[k]} onChange={e => setCfg({ ...cfg, [k]: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" /></label>)}</div>
      <label className="mt-3 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={cfg.allowSms} onChange={e => setCfg({ ...cfg, allowSms: e.target.checked })} />Allow SMS campaigns (each message costs money)</label>
      <button onClick={saveCfg} className="mt-3 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">Save settings</button></div>}
    {!list ? <p className="p-8 text-center text-sm text-slate-500">Loading…</p> : list.length === 0 ? <p className={box + ' p-8 text-center text-sm text-slate-500'}>No campaigns yet. Press &quot;Add the starter set&quot; to begin with seven ready-made messages.</p> : <div className="space-y-3">{list.map(c => <Card key={c.id + c.updatedAt} c={c} onChanged={load} />)}</div>}
  </>;
}
