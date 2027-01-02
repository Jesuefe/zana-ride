'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, fetchBlobUrl } from '@/lib/api/client';

const msg = (e: any) => String(e?.message ?? e ?? 'Something went wrong');
const time = (d?: string | null) => (d ? new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' }) : '—');
const ago = (d?: string | null) => { if (!d) return 'never'; const m = Math.round((Date.now() - +new Date(d)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const hm = (mins: number) => `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
const FLAG: Record<string, string> = { LATE: 'Late', LEFT_EARLY: 'Left early', NO_CLOCK_IN: 'No clock-in', NOT_CLOCKED_OUT: 'Not clocked out' };
const DOT: Record<string, string> = { ACTIVE: '#16a34a', AWAY: '#d97706', OFFLINE: '#9ca3af' };
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function AttendancePage() {
  const [week, setWeek] = useState<any>(null);
  const [live, setLive] = useState<any[] | null>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [manager, setManager] = useState(false);
  const [error, setError] = useState(''); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const [viewUser, setViewUser] = useState<string>('');
  const [sessions, setSessions] = useState<any[]>([]); const [summary, setSummary] = useState<any>(null);
  const [sched, setSched] = useState<{ startTime: string; endTime: string; workDays: string } | null>(null);

  const loadWeek = useCallback(() => {
    api.get<any>(`/staff-presence/week${viewUser ? `?userId=${encodeURIComponent(viewUser)}` : ''}`).then(w => { setWeek(w); if (viewUser) setSched(w.schedule); }).catch(e => setError(msg(e)));
  }, [viewUser]);
  const loadBoard = useCallback(() => {
    api.get<any[]>('/staff-presence/live').then(r => { setManager(true); setLive(r); api.get<any[]>('/staff-presence/alerts').then(setAlerts).catch(() => {}); }).catch(() => setManager(false));
  }, []);
  useEffect(() => { loadWeek(); }, [loadWeek]);
  useEffect(() => { if (viewUser) api.get<any[]>(`/staff-presence/sessions?userId=${encodeURIComponent(viewUser)}`).then(setSessions).catch(() => setSessions([])); else setSessions([]); }, [viewUser]);
  useEffect(() => { if (manager) api.get<any>('/staff-presence/summary').then(setSummary).catch(() => {}); }, [manager]);
  useEffect(() => { loadBoard(); const t = setInterval(loadBoard, 30000); return () => clearInterval(t); }, [loadBoard]);

  const run = async (fn: () => Promise<any>, ok: string) => { setBusy(true); setError(''); setNote(''); try { await fn(); setNote(ok); loadWeek(); loadBoard(); } catch (e) { setError(msg(e)); } finally { setBusy(false); } };

  const checkIn = () => {
    if (!navigator.geolocation) return setError('This browser cannot share a location.');
    setBusy(true); setError(''); setNote('');
    navigator.geolocation.getCurrentPosition(
      p => api.post('/staff-presence/checkin', { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy }).then(() => setNote('Location check-in saved.')).catch(e => setError(msg(e))).finally(() => setBusy(false)),
      () => { setBusy(false); setError('Location was not shared, so nothing was saved.'); },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  const exportCsv = async () => {
    try { const url = await fetchBlobUrl(`/staff-presence/export?userId=${encodeURIComponent(viewUser)}`); const a = document.createElement('a'); a.href = url; a.download = `timesheet-${week?.weekDays?.[0] ?? 'week'}.csv`; a.click(); URL.revokeObjectURL(url); } catch (e) { setError(msg(e)); }
  };
  const toggleDay = (n: number) => { if (!sched) return; const set = new Set(sched.workDays.split(',').filter(Boolean).map(Number)); set.has(n) ? set.delete(n) : set.add(n); setSched({ ...sched, workDays: Array.from(set).sort().join(',') }); };

  const card: React.CSSProperties = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 16, marginBottom: 16 };
  const btn = (bg = '#111827'): React.CSSProperties => ({ background: bg, color: '#fff', border: 0, borderRadius: 8, padding: '8px 14px', cursor: busy ? 'wait' : 'pointer', fontWeight: 600 });

  return (
    <div style={{ maxWidth: 980, margin: '0 auto', padding: 16 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 4 }}>Attendance</h1>
      <p style={{ color: '#6b7280', marginBottom: 16 }}>Clock in and out, see your week, and (for HR and admins) who is working right now.</p>
      {error && <div style={{ ...card, borderColor: '#fca5a5', background: '#fef2f2', color: '#991b1b' }}>{error}</div>}
      {note && <div style={{ ...card, borderColor: '#86efac', background: '#f0fdf4', color: '#166534' }}>{note}</div>}

      <div style={card}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <b>{viewUser ? 'Selected person' : 'My day'}</b>
          {!viewUser && (week?.clockedIn
            ? <button style={btn('#b91c1c')} disabled={busy} onClick={() => run(() => api.post('/staff-presence/clock-out'), 'Clocked out.')}>Clock out</button>
            : <button style={btn('#15803d')} disabled={busy} onClick={() => run(() => api.post('/staff-presence/clock-in'), 'Clocked in.')}>Clock in</button>)}
          {!viewUser && <button style={btn('#374151')} disabled={busy} onClick={checkIn}>Check in here (shares my location once)</button>}
          {viewUser && <button style={btn('#374151')} onClick={() => { setViewUser(''); setSched(null); }}>Back to my week</button>}
          {viewUser && manager && <button style={btn('#1d4ed8')} onClick={exportCsv}>Download timesheet (CSV)</button>}
        </div>
        <table style={{ width: '100%', marginTop: 12, borderCollapse: 'collapse', fontSize: 14 }}>
          <thead><tr style={{ textAlign: 'left', color: '#6b7280' }}><th>Day</th><th>In</th><th>Out</th><th>Active</th><th>Notes</th></tr></thead>
          <tbody>
            {(week?.days ?? []).map((d: any, i: number) => (
              <tr key={d.day} style={{ borderTop: '1px solid #f3f4f6', opacity: d.workDay ? 1 : 0.5 }}>
                <td style={{ padding: '6px 0' }}>{DAYS[i]} {d.day.slice(5)}</td><td>{time(d.clockIn)}</td><td>{time(d.clockOut)}</td><td>{hm(d.activeMinutes)}</td>
                <td style={{ color: d.flags.length ? '#b45309' : '#6b7280' }}>{d.workDay ? (d.flags.map((f: string) => FLAG[f] ?? f).join(', ') || '—') : 'Day off'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {week && <p style={{ color: '#6b7280', fontSize: 13, marginTop: 8 }}>Expected hours: {week.schedule.startTime}–{week.schedule.endTime} (Kigali time).</p>}
      </div>

      {viewUser && manager && sched && (
        <div style={card}>
          <b>Working hours for this person</b>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
            <label>Start <input type="time" value={sched.startTime} onChange={e => setSched({ ...sched, startTime: e.target.value })} /></label>
            <label>End <input type="time" value={sched.endTime} onChange={e => setSched({ ...sched, endTime: e.target.value })} /></label>
            {DAYS.map((n, i) => <label key={n}><input type="checkbox" checked={sched.workDays.split(',').includes(String(i + 1))} onChange={() => toggleDay(i + 1)} /> {n}</label>)}
            <button style={btn()} disabled={busy} onClick={() => run(() => api.put(`/staff-presence/schedule/${viewUser}`, sched), 'Working hours saved.')}>Save</button>
          </div>
        </div>
      )}

      {viewUser && manager && (
        <div style={card}>
          <b>Sign-ins this week</b>
          <table style={{ width: '100%', marginTop: 8, borderCollapse: 'collapse', fontSize: 14 }}>
            <thead><tr style={{ textAlign: 'left', color: '#6b7280' }}><th>Signed in</th><th>Signed out</th><th>Length</th><th>Place</th><th>Device</th><th>Ended by</th></tr></thead>
            <tbody>
              {sessions.map(x => (
                <tr key={x.id} style={{ borderTop: '1px solid #f3f4f6' }}>
                  <td style={{ padding: '6px 0' }}>{new Date(x.startedAt).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'Africa/Kigali' })} {time(x.startedAt)}</td>
                  <td>{x.endedAt ? time(x.endedAt) : 'Still signed in'}</td><td>{hm(x.minutes)}</td>
                  <td>{[x.city, x.country].filter(Boolean).join(', ') || '—'}{x.ip ? <span style={{ color: '#9ca3af' }}> · {x.ip}</span> : null}</td>
                  <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.device ?? '—'}</td>
                  <td>{x.endReason === 'LOGOUT' ? 'Signed out' : x.endReason === 'IDLE' ? 'Went idle' : x.endReason === 'EXPIRED' ? 'Expired' : x.endReason === 'STILL_SIGNED_IN' ? '—' : '—'}</td>
                </tr>
              ))}
              {sessions.length === 0 && <tr><td colSpan={6} style={{ padding: 12, color: '#6b7280' }}>No sign-ins this week.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {manager && summary && !viewUser && (
        <div style={card}>
          <b>Everyone this week (active time)</b>
          <table style={{ width: '100%', marginTop: 8, borderCollapse: 'collapse', fontSize: 14 }}>
            <thead><tr style={{ textAlign: 'left', color: '#6b7280' }}><th>Person</th>{DAYS.map(d => <th key={d}>{d}</th>)}<th>Total</th><th>Days clocked in</th></tr></thead>
            <tbody>
              {summary.rows.map((r: any) => (
                <tr key={r.userId} style={{ borderTop: '1px solid #f3f4f6' }}>
                  <td style={{ padding: '6px 0' }}>{r.name}</td>{r.perDay.map((m: number, i: number) => <td key={i}>{m ? hm(m) : '—'}</td>)}<td><b>{hm(r.totalMinutes)}</b></td><td>{r.daysClockedIn}</td>
                </tr>
              ))}
              {summary.rows.length === 0 && <tr><td colSpan={10} style={{ padding: 12, color: '#6b7280' }}>No staff accounts yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {manager && (
        <>
          {alerts.length > 0 && (
            <div style={{ ...card, borderColor: '#fcd34d', background: '#fffbeb' }}>
              <b>New place or device (last 14 days)</b>
              <ul style={{ margin: '8px 0 0 18px', fontSize: 14 }}>
                {alerts.map(a => <li key={a.id}>{a.name} signed in from {[a.city, a.country].filter(Boolean).join(', ') || 'an unknown place'}{a.newCountry ? ' (new country)' : ' (new device)'} · {ago(a.at)}</li>)}
              </ul>
            </div>
          )}
          <div style={card}>
            <b>Who is working now</b> <span style={{ color: '#6b7280', fontSize: 13 }}>updates every 30 seconds</span>
            <table style={{ width: '100%', marginTop: 8, borderCollapse: 'collapse', fontSize: 14 }}>
              <thead><tr style={{ textAlign: 'left', color: '#6b7280' }}><th>Person</th><th>Status</th><th>Last active</th><th>Signed in from</th><th>Active today</th><th>Clocked in</th><th /></tr></thead>
              <tbody>
                {(live ?? []).map(r => (
                  <tr key={r.userId} style={{ borderTop: '1px solid #f3f4f6' }}>
                    <td style={{ padding: '6px 0' }}>{r.name}<div style={{ color: '#9ca3af', fontSize: 12 }}>{r.employeeCode ?? ''} {r.workMode ? `· ${r.workMode}` : ''}</div></td>
                    <td><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 9, background: DOT[r.presence], marginRight: 6 }} />{r.presence === 'ACTIVE' ? 'Active' : r.presence === 'AWAY' ? 'Away' : 'Offline'}</td>
                    <td>{ago(r.lastSeenAt)}</td><td>{[r.city, r.country].filter(Boolean).join(', ') || '—'}</td><td>{hm(r.activeMinutesToday)}</td><td>{r.clockedIn ? `Since ${time(r.clockInAt)}` : 'No'}</td>
                    <td><button style={{ ...btn('#374151'), padding: '4px 10px' }} onClick={() => setViewUser(r.userId)}>Week</button></td>
                  </tr>
                ))}
                {live && live.length === 0 && <tr><td colSpan={7} style={{ padding: 12, color: '#6b7280' }}>No staff accounts yet. Add people in the People page.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div style={{ ...card, background: '#f9fafb' }}>
        <b>What is tracked, and what is not</b>
        <ul style={{ margin: '8px 0 0 18px', fontSize: 14, lineHeight: 1.6 }}>
          <li><b>Tracked:</b> when you sign in and out, how long you were actively using this dashboard (the page open and the mouse or keyboard used in the last 5 minutes), the device type, and your approximate city and country from your network address.</li>
          <li><b>Only when you press the button:</b> one location check-in. Your location is never collected in the background.</li>
          <li><b>Never tracked:</b> screenshots, what you type, where your mouse is, other apps or websites, or your phone&apos;s location.</li>
          <li>HR and admins can see this page&apos;s data. Timesheet exports, working-hours changes, clock-ins and location check-ins are recorded in the audit log.</li>
        </ul>
      </div>
    </div>
  );
}
