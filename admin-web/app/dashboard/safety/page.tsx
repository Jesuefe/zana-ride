'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, BellOff, Bell, Radio, Wifi, WifiOff } from 'lucide-react';
import { api, getToken } from '../../../lib/api/client';
import { PageHeader } from '../../../components/ui';
import AlarmSound from '../../../components/safety/AlarmSound';
import IncidentDetail from '../../../components/safety/IncidentDetail';
import IncidentTable from '../../../components/safety/IncidentTable';
import NotificationBell from '../../../components/safety/NotificationBell';
import { AnalyticsSection, Audit, Contacts, History, Investigations, Reports, SettingsSection, Team } from '../../../components/safety/Sections';
import { Empty } from '../../../components/safety/ui';
import { useSafetyFeed } from '../../../components/safety/useSafetyFeed';
import { Level, Overview, Page, SosAlert, fmtDuration } from '../../../components/safety/types';

type Section = 'overview' | 'live' | 'history' | 'investigations' | 'team' | 'reports' | 'analytics' | 'contacts' | 'audit' | 'settings';
const ALL: { key: Section; label: string; levels: Level[] }[] = [
  { key: 'overview', label: 'Overview', levels: ['ADMIN', 'MANAGER', 'AUDITOR'] },
  { key: 'live', label: 'Live incidents', levels: ['ADMIN', 'MANAGER', 'OFFICER'] },
  { key: 'history', label: 'Incident history', levels: ['ADMIN', 'MANAGER', 'AUDITOR', 'OFFICER'] },
  { key: 'investigations', label: 'Investigations', levels: ['ADMIN', 'MANAGER', 'AUDITOR', 'OFFICER'] },
  { key: 'team', label: 'Response teams', levels: ['ADMIN', 'MANAGER', 'AUDITOR'] },
  { key: 'reports', label: 'Safety reports', levels: ['ADMIN', 'MANAGER', 'AUDITOR'] },
  { key: 'analytics', label: 'Analytics', levels: ['ADMIN', 'MANAGER', 'AUDITOR'] },
  { key: 'contacts', label: 'Emergency contacts', levels: ['ADMIN', 'MANAGER', 'AUDITOR', 'OFFICER'] },
  { key: 'audit', label: 'Audit log', levels: ['ADMIN', 'MANAGER', 'AUDITOR'] },
  { key: 'settings', label: 'Safety settings', levels: ['ADMIN', 'MANAGER', 'AUDITOR'] },
];
const LEVEL_NAME: Record<Level, string> = { ADMIN: 'Safety administrator', MANAGER: 'Safety manager', OFFICER: 'Safety officer', AUDITOR: 'Safety auditor (read-only)' };

function Kpi({ label, value, tone, hint }: { label: string; value: string | number; tone?: 'red' | 'amber' | 'green'; hint?: string }) {
  const c = tone === 'red' ? 'text-red-600' : tone === 'amber' ? 'text-amber-600' : tone === 'green' ? 'text-emerald-600' : 'text-slate-900';
  return <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className={`mt-1 text-3xl font-black ${c}`}>{value}</p>{hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}</div>;
}

export default function SafetyCenter() {
  const [authed, setAuthed] = useState(false);
  const [me, setMe] = useState<{ userId: string; level: Level } | null>(null);
  const [denied, setDenied] = useState(false);
  const [section, setSection] = useState<Section>('overview');
  const [now, setNow] = useState(Date.now());
  const [overview, setOverview] = useState<Overview | null>(null);
  const [openRows, setOpenRows] = useState<SosAlert[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [alarm, setAlarm] = useState(false);
  const [muted, setMuted] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [tick, setTick] = useState(0);
  const known = useRef<Set<string>>(new Set());
  const first = useRef(true);

  useEffect(() => { if (getToken()) setAuthed(true); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  useEffect(() => {
    if (!authed) return;
    api.get<{ userId: string; level: Level }>('/safety/me').then(m => {
      setMe(m);
      const sp = new URLSearchParams(window.location.search);
      const want = sp.get('s') as Section | null;
      const allowed = ALL.filter(n => n.levels.includes(m.level));
      setSection(want && allowed.some(n => n.key === want) ? want : allowed[0].key);
      if (sp.get('i')) setSelectedId(sp.get('i'));
    }).catch(() => { setDenied(true); setLoading(false); });
  }, [authed]);

  const go = (s: Section) => { setSection(s); window.history.replaceState(null, '', `?s=${s}`); };
  const level = me?.level;
  const manager = level === 'ADMIN' || level === 'MANAGER';

  const loadCore = useCallback(async () => {
    if (!level) return;
    try {
      const open = await api.get<Page<SosAlert>>('/safety/incidents?status=OPEN&pageSize=50');
      setOpenRows(open.items);
      if (level !== 'OFFICER') setOverview(await api.get<Overview>('/safety/overview'));
      setLastSync(new Date()); setError('');
      const ids = new Set(open.items.filter(a => a.status === 'ACTIVE').map(a => a.id));
      if (!first.current && [...ids].some(id => !known.current.has(id))) setAlarm(true);
      if (ids.size === 0) setAlarm(false);
      known.current = ids; first.current = false;
    } catch { setError('Could not load safety data. Retrying automatically.'); }
    finally { setLoading(false); }
  }, [level]);
  useEffect(() => { void loadCore(); }, [loadCore]);

  const { connected } = useSafetyFeed(authed && !!level, {
    onAlert: () => { setAlarm(true); void loadCore(); setTick(t => t + 1); },
    onStatus: () => { void loadCore(); setTick(t => t + 1); },
    onFallbackPoll: () => { void loadCore(); },
    onNotification: () => setTick(t => t + 1),
  });

  if (!authed) return null;
  if (denied) return <Empty text="Your account does not have access to the Safety Center. Ask a Safety Administrator to add you." />;
  if (!me || !level) return <Empty text="Loading…" />;

  const nav = ALL.filter(n => n.levels.includes(level));
  const activeCount = overview?.active ?? openRows.filter(a => a.status === 'ACTIVE').length;
  const openLink = (link: string) => { const u = new URL(link, window.location.origin); const s = u.searchParams.get('s') as Section | null; if (s && nav.some(n => n.key === s)) go(s); const i = u.searchParams.get('i'); if (i) setSelectedId(i); };

  return (
    <div className="space-y-5">
      <AlarmSound active={alarm && !muted && level !== 'AUDITOR'} />
      <PageHeader eyebrow="Safety" title="Safety command center" desc={`Zana Ride safety operations · Africa/Kigali · ${LEVEL_NAME[level]} · ${lastSync ? 'synced ' + lastSync.toLocaleTimeString('en-GB', { timeZone: 'Africa/Kigali' }) : 'connecting'}`}
        actions={<div className="flex items-center gap-2">
          <span className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${connected ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>{connected ? <Wifi size={12} /> : <WifiOff size={12} />}{connected ? 'Live' : 'Polling'}</span>
          {alarm && level !== 'AUDITOR' && <button onClick={() => setMuted(m => !m)} className="flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white">{muted ? <BellOff size={13} /> : <Bell size={13} />}{muted ? 'Unmute' : 'Mute alarm'}</button>}
          <NotificationBell refreshKey={tick} onOpenLink={openLink} />
          <button onClick={() => { void loadCore(); setTick(t => t + 1); }} aria-label="Refresh" className="rounded-lg border border-slate-300 bg-white p-2"><RefreshCw size={14} /></button>
        </div>} />

      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1">
        {nav.map(n => <button key={n.key} onClick={() => go(n.key)} className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold ${section === n.key ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{n.label}{n.key === 'live' && activeCount > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[10px] text-white">{activeCount}</span>}{n.key === 'reports' && (overview?.openReports ?? 0) > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[10px] text-slate-900">{overview!.openReports}</span>}</button>)}
      </nav>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700">{error}</div>}
      {loading && <Empty text="Loading safety data…" />}

      {!loading && section === 'overview' && <>
        {activeCount > 0 && manager && <div className="flex items-center gap-3 rounded-xl border border-red-300 bg-red-50 p-4"><Radio className="text-red-600" size={20} /><p className="text-sm font-bold text-red-800">{activeCount} active SOS alert{activeCount === 1 ? '' : 's'} waiting for acknowledgement</p><button onClick={() => go('live')} className="ml-auto rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white">Open live incidents</button></div>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Active SOS alerts" value={overview?.active ?? 0} tone={activeCount ? 'red' : 'green'} hint="Not yet acknowledged" />
          <Kpi label="Unassigned open" value={overview?.unassigned ?? 0} tone={(overview?.unassigned ?? 0) ? 'amber' : undefined} hint="No responsible officer" />
          <Kpi label="Acknowledged" value={overview?.acknowledged ?? 0} tone="amber" hint="Being handled, not closed" />
          <Kpi label="Escalated (open)" value={overview?.escalated ?? 0} tone={(overview?.escalated ?? 0) ? 'red' : undefined} hint="Level 2 or higher" />
          <Kpi label="Resolved" value={overview?.resolved ?? 0} tone="green" hint={`${overview?.total ?? 0} incidents all time`} />
          <Kpi label="Open safety reports" value={overview?.openReports ?? 0} tone={(overview?.openReports ?? 0) ? 'amber' : undefined} hint="Ride reports from customers" />
          <Kpi label="Avg time to acknowledge" value={fmtDuration(overview?.avgAckSeconds ?? null)} hint={overview?.ackSample ? `Last ${overview.windowDays} days · ${overview.ackSample} alerts` : 'No acknowledged alerts yet'} />
          <Kpi label="Acknowledged within target" value={overview?.ackWithinTargetPct == null ? '—' : `${overview.ackWithinTargetPct}%`} hint={`Target ${fmtDuration(overview?.ackTargetSeconds ?? null)} · ${overview?.officersActive ?? 0} personnel active`} />
        </div>
        <div><div className="mb-2 flex items-center justify-between"><p className="text-sm font-black text-slate-900">Live operations</p>{level !== 'AUDITOR' && <button onClick={() => go('live')} className="text-xs font-bold text-[#00806A]">View all</button>}</div>
          {openRows.length === 0 ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-8 text-center"><p className="font-black text-emerald-700">All clear</p><p className="mt-1 text-sm text-emerald-700/80">No open incidents. Monitoring is active.</p></div> : <IncidentTable rows={openRows.slice(0, 8)} now={now} onOpen={a => setSelectedId(a.id)} />}</div>
      </>}

      {!loading && section === 'live' && <div><p className="mb-2 text-sm text-slate-600">{level === 'OFFICER' ? 'Incidents assigned to you that are not yet resolved.' : 'Every incident that is not yet resolved, highest level first. Acknowledging never removes an incident from this queue.'}</p>
        {openRows.length === 0 ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-10 text-center"><p className="font-black text-emerald-700">All clear</p><p className="mt-1 text-sm text-emerald-700/80">No open incidents.</p></div> : <IncidentTable rows={openRows} now={now} onOpen={a => setSelectedId(a.id)} />}</div>}

      {section === 'history' && <History now={now} tick={tick} level={level} onOpen={a => setSelectedId(a.id)} setError={setError} />}
      {section === 'investigations' && <Investigations level={level} setError={setError} />}
      {section === 'team' && <Team level={level} setError={setError} />}
      {section === 'reports' && <Reports level={level} tick={tick} setError={setError} />}
      {section === 'analytics' && <AnalyticsSection setError={setError} />}
      {section === 'contacts' && <Contacts level={level} setError={setError} />}
      {section === 'audit' && <Audit tick={tick} setError={setError} />}
      {section === 'settings' && <SettingsSection setError={setError} />}

      {selectedId && <IncidentDetail id={selectedId} level={level} myId={me.userId} now={now} onClose={() => setSelectedId(null)} onChanged={() => { void loadCore(); setTick(t => t + 1); }} />}
    </div>
  );
}
