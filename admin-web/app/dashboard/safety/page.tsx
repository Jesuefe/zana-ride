'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Bell, BellOff, Radio, Search, ChevronLeft, ChevronRight, Phone, Wifi, WifiOff } from 'lucide-react';
import { api, getToken } from '../../../lib/api/client';
import { PageHeader } from '../../../components/ui';
import AlarmSound from '../../../components/safety/AlarmSound';
import IncidentDetail, { StatusPill } from '../../../components/safety/IncidentDetail';
import { useSafetyFeed } from '../../../components/safety/useSafetyFeed';
import { AuditRow, Overview, Page, SosAlert, TripReport, fmtDuration, fullName, kigali, shortId } from '../../../components/safety/types';

type Section = 'overview' | 'live' | 'history' | 'reports' | 'audit' | 'contacts';
const NAV: { key: Section; label: string }[] = [
  { key: 'overview', label: 'Overview' }, { key: 'live', label: 'Live incidents' }, { key: 'history', label: 'Incident history' },
  { key: 'reports', label: 'Safety reports' }, { key: 'audit', label: 'Audit log' }, { key: 'contacts', label: 'Emergency contacts' },
];
const PLANNED = ['Investigations', 'Response teams', 'Analytics', 'Safety settings'];

function Kpi({ label, value, tone, hint }: { label: string; value: string | number; tone?: 'red' | 'amber' | 'green'; hint?: string }) {
  const c = tone === 'red' ? 'text-red-600' : tone === 'amber' ? 'text-amber-600' : tone === 'green' ? 'text-emerald-600' : 'text-slate-900';
  return <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className={`mt-1 text-3xl font-black ${c}`}>{value}</p>{hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}</div>;
}

function IncidentTable({ rows, now, onOpen }: { rows: SosAlert[]; now: number; onOpen: (a: SosAlert) => void }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500"><th className="px-4 py-3">Incident</th><th className="px-4 py-3">Reporter</th><th className="px-4 py-3">Trip</th><th className="px-4 py-3">Triggered (Kigali)</th><th className="px-4 py-3">Age</th><th className="px-4 py-3">Status</th></tr></thead>
        <tbody>{rows.map(a => (
          <tr key={a.id} onClick={() => onOpen(a)} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${a.status === 'ACTIVE' ? 'bg-red-50/60' : ''}`}>
            <td className="px-4 py-3 font-mono text-xs font-bold">{shortId(a.id)}<span className="ml-2 font-sans text-[10px] font-semibold text-slate-500">{a.role === 'DRIVER' ? 'Driver' : 'Passenger'}</span></td>
            <td className="px-4 py-3"><p className="font-semibold text-slate-900">{fullName(a.customer)}</p><p className="text-xs text-slate-500">{a.customer.phone}</p></td>
            <td className="px-4 py-3 text-xs text-slate-600">{a.trip ? `${a.trip.pickupAddress} → ${a.trip.destinationAddress}` : '—'}</td>
            <td className="px-4 py-3 text-xs">{kigali(a.createdAt)}</td>
            <td className="px-4 py-3 font-mono text-xs">{a.status === 'RESOLVED' ? '—' : fmtDuration(Math.max(0, Math.floor((now - new Date(a.createdAt).getTime()) / 1000)))}</td>
            <td className="px-4 py-3"><StatusPill status={a.status} /></td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  return <div className="mt-3 flex items-center justify-between text-xs text-slate-600"><span>{total} incident{total === 1 ? '' : 's'}</span><div className="flex items-center gap-2"><button disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-lg border border-slate-300 bg-white p-1.5 disabled:opacity-40"><ChevronLeft size={14} /></button><span>Page {page} of {pages}</span><button disabled={page >= pages} onClick={() => onPage(page + 1)} className="rounded-lg border border-slate-300 bg-white p-1.5 disabled:opacity-40"><ChevronRight size={14} /></button></div></div>;
}

export default function SafetyCenter() {
  const [authed, setAuthed] = useState(false);
  const [section, setSection] = useState<Section>('overview');
  const [now, setNow] = useState(Date.now());
  const [overview, setOverview] = useState<Overview | null>(null);
  const [openRows, setOpenRows] = useState<SosAlert[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SosAlert | null>(null);
  const [alarm, setAlarm] = useState(false);
  const [muted, setMuted] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [tick, setTick] = useState(0); // bump to refresh paged views

  // history
  const [hist, setHist] = useState<Page<SosAlert> | null>(null);
  const [histQ, setHistQ] = useState(''); const [histStatus, setHistStatus] = useState('ALL'); const [histRole, setHistRole] = useState(''); const [histFrom, setHistFrom] = useState(''); const [histTo, setHistTo] = useState(''); const [histPage, setHistPage] = useState(1);
  const [reports, setReports] = useState<TripReport[]>([]); const [reportFilter, setReportFilter] = useState<'OPEN' | 'RESOLVED' | 'ALL'>('OPEN'); const [reportBusy, setReportBusy] = useState<string | null>(null);
  const [audit, setAudit] = useState<Page<AuditRow> | null>(null); const [auditPage, setAuditPage] = useState(1);
  const knownActive = useRef<Set<string>>(new Set());
  const first = useRef(true);

  useEffect(() => { if (getToken()) setAuthed(true); const s = new URLSearchParams(window.location.search).get('s') as Section | null; if (s && NAV.some(n => n.key === s)) setSection(s); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const go = (s: Section) => { setSection(s); window.history.replaceState(null, '', `?s=${s}`); };

  const loadCore = useCallback(async () => {
    try {
      const [ov, open] = await Promise.all([api.get<Overview>('/sos/overview'), api.get<Page<SosAlert>>('/sos/incidents?status=OPEN&pageSize=50')]);
      setOverview(ov); setOpenRows(open.items); setLastSync(new Date()); setError('');
      const ids = new Set(open.items.filter(a => a.status === 'ACTIVE').map(a => a.id));
      const fresh = [...ids].some(id => !knownActive.current.has(id));
      if (fresh && !first.current) setAlarm(true);
      if (ids.size === 0) setAlarm(false);
      knownActive.current = ids; first.current = false;
      setSelected(cur => cur ? (open.items.find(a => a.id === cur.id) ?? cur) : cur);
    } catch { setError('Could not load safety data. Retrying automatically.'); }
    finally { setLoading(false); }
  }, []);

  const { connected } = useSafetyFeed(authed, {
    onAlert: () => { setAlarm(true); void loadCore(); setTick(t => t + 1); },
    onStatus: () => { void loadCore(); setTick(t => t + 1); },
    onFallbackPoll: () => { void loadCore(); },
  });
  useEffect(() => { if (authed) void loadCore(); }, [authed, loadCore]);

  useEffect(() => {
    if (!authed || section !== 'history') return;
    const p = new URLSearchParams({ page: String(histPage), pageSize: '20' });
    if (histStatus !== 'ALL') p.set('status', histStatus); if (histRole) p.set('role', histRole); if (histQ.trim()) p.set('q', histQ.trim());
    if (histFrom) p.set('from', new Date(histFrom + 'T00:00:00+02:00').toISOString()); if (histTo) p.set('to', new Date(histTo + 'T23:59:59+02:00').toISOString());
    const t = setTimeout(() => { api.get<Page<SosAlert>>(`/sos/incidents?${p}`).then(setHist).catch(() => setError('Could not load incident history.')); }, 250);
    return () => clearTimeout(t);
  }, [authed, section, histPage, histStatus, histRole, histQ, histFrom, histTo, tick]);
  useEffect(() => { setHistPage(1); }, [histStatus, histRole, histQ, histFrom, histTo]);

  const loadReports = useCallback(async () => { try { setReports(await api.get<TripReport[]>('/admin/trips/reports')); } catch { setReports([]); } }, []);
  useEffect(() => { if (authed && (section === 'reports' || section === 'overview')) void loadReports(); }, [authed, section, loadReports]);
  useEffect(() => { if (authed && section === 'audit') api.get<Page<AuditRow>>(`/sos/audit?page=${auditPage}`).then(setAudit).catch(() => setError('Could not load the audit log.')); }, [authed, section, auditPage, tick]);

  const resolveReport = async (id: string) => { setReportBusy(id); try { await api.patch(`/admin/trips/reports/${id}/resolve`); await loadReports(); } catch { setError('Could not resolve the report.'); } finally { setReportBusy(null); } };

  if (!authed) return null;
  const activeCount = overview?.active ?? 0;
  const shownReports = reports.filter(r => reportFilter === 'ALL' || r.status === reportFilter);

  return (
    <div className="space-y-5">
      <AlarmSound active={alarm && !muted} />
      <PageHeader eyebrow="Safety" title="Safety command center" desc={`Zana Ride safety operations · Africa/Kigali · ${lastSync ? 'synced ' + lastSync.toLocaleTimeString('en-GB', { timeZone: 'Africa/Kigali' }) : 'connecting'}`}
        actions={<div className="flex items-center gap-2">
          <span className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${connected ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>{connected ? <Wifi size={12} /> : <WifiOff size={12} />}{connected ? 'Live' : 'Polling'}</span>
          {alarm && <button onClick={() => setMuted(m => !m)} className="flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white">{muted ? <BellOff size={13} /> : <Bell size={13} />}{muted ? 'Unmute' : 'Mute alarm'}</button>}
          <button onClick={() => { void loadCore(); setTick(t => t + 1); }} aria-label="Refresh" className="rounded-lg border border-slate-300 bg-white p-2"><RefreshCw size={14} /></button>
        </div>} />

      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1">
        {NAV.map(n => <button key={n.key} onClick={() => go(n.key)} className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold ${section === n.key ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{n.label}{n.key === 'live' && activeCount > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[10px] text-white">{activeCount}</span>}{n.key === 'reports' && (overview?.openReports ?? 0) > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[10px] text-slate-900">{overview!.openReports}</span>}</button>)}
        {PLANNED.map(p => <span key={p} title="Planned for a later phase" className="flex shrink-0 cursor-not-allowed items-center gap-1 px-3 py-2 text-sm font-semibold text-slate-300">{p}<span className="rounded bg-slate-100 px-1 text-[9px] text-slate-400">SOON</span></span>)}
      </nav>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700">{error}</div>}
      {loading && <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading safety data…</div>}

      {!loading && section === 'overview' && <>
        {activeCount > 0 && <div className="flex items-center gap-3 rounded-xl border border-red-300 bg-red-50 p-4"><Radio className="text-red-600" size={20} /><p className="text-sm font-bold text-red-800">{activeCount} active SOS alert{activeCount === 1 ? '' : 's'} waiting for acknowledgement</p><button onClick={() => go('live')} className="ml-auto rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white">Open live incidents</button></div>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Active SOS alerts" value={overview?.active ?? 0} tone={activeCount ? 'red' : 'green'} hint="Not yet acknowledged" />
          <Kpi label="Acknowledged" value={overview?.acknowledged ?? 0} tone="amber" hint="Being handled, not closed" />
          <Kpi label="Resolved" value={overview?.resolved ?? 0} tone="green" hint={`${overview?.total ?? 0} incidents all time`} />
          <Kpi label="Open safety reports" value={overview?.openReports ?? 0} tone={(overview?.openReports ?? 0) ? 'amber' : undefined} hint="Ride reports from customers" />
          <Kpi label="Avg time to acknowledge" value={fmtDuration(overview?.avgAckSeconds ?? null)} hint={overview?.ackSample ? `Last ${overview.windowDays} days · ${overview.ackSample} alerts` : 'No acknowledged alerts yet'} />
          <Kpi label="Acknowledged within target" value={overview?.ackWithinTargetPct == null ? '—' : `${overview.ackWithinTargetPct}%`} hint={`Target ${fmtDuration(overview?.ackTargetSeconds ?? null)} · last ${overview?.windowDays ?? 30} days`} />
        </div>
        <div><div className="mb-2 flex items-center justify-between"><p className="text-sm font-black text-slate-900">Open incidents</p><button onClick={() => go('live')} className="text-xs font-bold text-[#00806A]">View all</button></div>
          {openRows.length === 0 ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-8 text-center"><p className="font-black text-emerald-700">All clear</p><p className="mt-1 text-sm text-emerald-700/80">No open incidents. Monitoring is active.</p></div> : <IncidentTable rows={openRows.slice(0, 8)} now={now} onOpen={setSelected} />}</div>
      </>}

      {!loading && section === 'live' && <div><p className="mb-2 text-sm text-slate-600">Every incident that is not yet resolved. Acknowledging an alert never removes it from this queue.</p>
        {openRows.length === 0 ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-10 text-center"><p className="font-black text-emerald-700">All clear</p><p className="mt-1 text-sm text-emerald-700/80">No open incidents.</p></div> : <IncidentTable rows={openRows} now={now} onOpen={setSelected} />}</div>}

      {section === 'history' && <div>
        <div className="mb-3 grid gap-2 md:grid-cols-5">
          <div className="relative md:col-span-2"><Search size={14} className="absolute left-3 top-3 text-slate-400" /><input value={histQ} onChange={e => setHistQ(e.target.value)} placeholder="Search incident ID, name, phone, trip ID" className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm" /></div>
          <select value={histStatus} onChange={e => setHistStatus(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="ACKNOWLEDGED">Acknowledged</option><option value="RESOLVED">Resolved</option></select>
          <select value={histRole} onChange={e => setHistRole(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">Passenger and driver</option><option value="CUSTOMER">Passenger SOS</option><option value="DRIVER">Driver SOS</option></select>
          <div className="flex gap-2"><input type="date" value={histFrom} onChange={e => setHistFrom(e.target.value)} aria-label="From" className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs" /><input type="date" value={histTo} onChange={e => setHistTo(e.target.value)} aria-label="To" className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs" /></div>
        </div>
        {!hist ? <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading…</div> : hist.items.length === 0 ? <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">No incidents match these filters.</div> : <><IncidentTable rows={hist.items} now={now} onOpen={setSelected} /><Pager page={hist.page} pages={hist.pages} total={hist.total} onPage={setHistPage} /></>}
      </div>}

      {section === 'reports' && <div className="space-y-3">
        <div className="flex gap-2">{(['OPEN', 'RESOLVED', 'ALL'] as const).map(v => <button key={v} onClick={() => setReportFilter(v)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${reportFilter === v ? 'bg-[#0B1F3A] text-white' : 'border border-slate-300 bg-white text-slate-600'}`}>{v === 'ALL' ? 'All' : v === 'OPEN' ? 'Open' : 'Resolved'}</button>)}</div>
        {shownReports.length === 0 ? <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">No reports in this view.</div> : shownReports.map(r => (
          <article key={r.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-black uppercase text-slate-900">{r.reason.replaceAll('_', ' ')}</p><p className="text-xs text-slate-500">{kigali(r.createdAt)}</p></div><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.status === 'OPEN' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>{r.status}</span></div>
            <p className="text-sm text-slate-700">{r.details || 'No additional details supplied.'}</p>
            <div className="grid gap-3 text-xs md:grid-cols-3"><div><p className="text-slate-500">Reporter</p><p className="font-semibold">{fullName(r.reporter)}</p><p className="text-slate-500">{r.reporter.phone}</p></div><div><p className="text-slate-500">Customer</p><p className="font-semibold">{fullName(r.trip.customer)}</p><p className="text-slate-500">{r.trip.customer.phone}</p></div><div><p className="text-slate-500">Driver</p><p className="font-semibold">{r.trip.driver ? fullName(r.trip.driver.user) : 'Not assigned'}</p><p className="text-slate-500">{r.trip.driver?.user.phone ?? '—'}</p></div></div>
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{r.trip.pickupAddress} → {r.trip.destinationAddress}</p>
            {r.status === 'OPEN' && <button onClick={() => void resolveReport(r.id)} disabled={reportBusy === r.id} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{reportBusy === r.id ? 'Saving…' : 'Mark resolved'}</button>}
          </article>))}
      </div>}

      {section === 'audit' && <div>
        <p className="mb-2 text-sm text-slate-600">Read-only record of safety actions. Entries cannot be edited from this page.</p>
        {!audit ? <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading…</div> : <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full min-w-[640px] text-left text-sm"><thead><tr className="text-[11px] uppercase tracking-wide text-slate-500"><th className="px-4 py-3">Time (Kigali)</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">By</th><th className="px-4 py-3">Entity</th></tr></thead><tbody>{audit.items.map(a => <tr key={a.id} className="border-t border-slate-100"><td className="px-4 py-2.5 text-xs">{kigali(a.createdAt)}</td><td className="px-4 py-2.5 text-xs font-bold">{a.action.replaceAll('_', ' ')}</td><td className="px-4 py-2.5 text-xs">{a.actor ? `${fullName(a.actor)} (${a.actor.role})` : 'System'}</td><td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{a.entityType}{a.entityId ? ' · ' + a.entityId.slice(0, 8) : ''}</td></tr>)}</tbody></table></div>
          <Pager page={audit.page} pages={audit.pages} total={audit.total} onPage={setAuditPage} /></>}
      </div>}

      {section === 'contacts' && <div className="max-w-xl rounded-xl border border-slate-200 bg-white p-5">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Rwanda · national emergency</p>
        <p className="mt-2 text-3xl font-black text-red-600">112</p>
        <p className="mt-1 text-sm text-slate-600">Rwanda National Police and emergency services. Please verify this number with operations before relying on it.</p>
        <a href="tel:112" className="mt-4 inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white"><Phone size={14} /> Call 112</a>
        <p className="mt-3 text-[11px] text-slate-500">Nothing is dialled automatically. Managing your own contact list arrives in a later phase.</p>
      </div>}

      {selected && <IncidentDetail alert={selected} now={now} onClose={() => setSelected(null)} onChanged={() => { void loadCore(); setTick(t => t + 1); }} />}
    </div>
  );
}
