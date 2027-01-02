'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track } from 'livekit-client';
import { api } from '@/lib/api/client';

const msg = (e: any) => String(e?.message ?? e ?? 'Something went wrong');
type Active = { id: string; role: 'caller' | 'agent'; label: string; startedAt: number | null };
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export default function CallsPage() {
  const [available, setAvailable] = useState(false);
  const [queue, setQueue] = useState<{ queues: { key: string; label: string }[]; ringing: any[] } | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [active, setActive] = useState<Active | null>(null);
  const [status, setStatus] = useState(''); const [error, setError] = useState('');
  const [muted, setMuted] = useState(false); const [secs, setSecs] = useState(0);
  const [testQueue, setTestQueue] = useState('INTERNAL');
  const roomRef = useRef<Room | null>(null); const audioEls = useRef<HTMLMediaElement[]>([]); const ctxRef = useRef<AudioContext | null>(null);

  const beep = useCallback(() => { try { const c = (ctxRef.current ??= new AudioContext()); const o = c.createOscillator(); const g = c.createGain(); o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.25); } catch { /* sound is optional */ } }, []);
  const loadHistory = useCallback(() => { api.get<any[]>('/desk-calls/history').then(setHistory).catch(() => {}); }, []);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  // Ringing calls: checked every 3 seconds, only while you are marked available and not already on a call.
  useEffect(() => {
    if (!available || active) return;
    let lastCount = 0;
    const tick = () => api.get<any>('/desk-calls/queue').then(q => { setQueue(q); if (q.ringing.length > lastCount) beep(); lastCount = q.ringing.length; }).catch(e => setError(msg(e)));
    tick(); const t = setInterval(tick, 3000); return () => clearInterval(t);
  }, [available, active, beep]);

  useEffect(() => { if (!active?.startedAt) return; const t = setInterval(() => setSecs(Math.round((Date.now() - active.startedAt!) / 1000)), 1000); return () => clearInterval(t); }, [active]);

  const leave = useCallback(async (endOnServer: boolean, id?: string) => {
    try { roomRef.current?.disconnect(); } catch { /* already closed */ }
    roomRef.current = null; audioEls.current.forEach(el => { try { el.remove(); } catch { /* gone */ } }); audioEls.current = [];
    if (endOnServer && id) await api.post(`/desk-calls/${id}/end`).catch(() => {});
    setActive(null); setSecs(0); setMuted(false); setStatus(''); loadHistory();
  }, [loadHistory]);
  useEffect(() => () => { try { roomRef.current?.disconnect(); } catch { /* closing */ } }, []);

  const join = async (t: { token: string; wsUrl: string }) => {
    const room = new Room({ adaptiveStream: true });
    room.on(RoomEvent.TrackSubscribed, track => { if (track.kind === Track.Kind.Audio) { const el = track.attach(); document.body.appendChild(el); audioEls.current.push(el); } });
    await room.connect(t.wsUrl, t.token);
    await room.localParticipant.setMicrophoneEnabled(true);
    roomRef.current = room; return room;
  };

  const startTest = async () => {
    setError('');
    try {
      const r = await api.post<any>('/desk-calls/test', { queue: testQueue, label: 'Staff test call' });
      setActive({ id: r.id, role: 'caller', label: 'Waiting for someone to answer…', startedAt: null });
      const room = await join(r);
      setStatus('Ringing. Ask the other person to open Calls, switch to Available and press Answer.');
      const poll = setInterval(async () => {
        try {
          const s = await api.get<any>(`/desk-calls/${r.id}/status`);
          if (s.status === 'ANSWERED') { setStatus('Connected'); setActive(a => a && { ...a, label: 'Connected', startedAt: a.startedAt ?? Date.now() }); }
          if (['ENDED', 'MISSED', 'CANCELLED'].includes(s.status)) { clearInterval(poll); setError(s.status === 'MISSED' ? 'Nobody answered in time.' : ''); await leave(false); }
        } catch { clearInterval(poll); await leave(false); }
      }, 2000);
      room.on(RoomEvent.Disconnected, () => clearInterval(poll));
    } catch (e) { setError(msg(e)); await leave(true); }
  };

  const answer = async (id: string, label: string) => {
    setError('');
    try {
      const r = await api.post<any>(`/desk-calls/${id}/answer`);
      setActive({ id, role: 'agent', label, startedAt: Date.now() }); setStatus('Connected');
      const room = await join(r);
      room.on(RoomEvent.ParticipantDisconnected, () => leave(true, id));
    } catch (e) { setError(msg(e)); loadHistory(); }
  };

  const toggleMute = async () => { const next = !muted; await roomRef.current?.localParticipant.setMicrophoneEnabled(!next); setMuted(next); };

  return (
    <div className="space-y-5">
      <div><h1 className="text-xl font-extrabold text-slate-900">Calls</h1><p className="text-sm text-slate-500">Answer calls for your section over the internet. Customers never see your personal number, and you never see theirs in full.</p></div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {active ? (
        <div className="rounded-2xl bg-slate-900 p-6 text-white">
          <p className="text-xs uppercase tracking-widest text-white/50">{active.role === 'caller' ? 'Your call' : 'On a call'}</p>
          <p className="mt-1 text-lg font-bold">{active.label}</p>
          <p className="mt-1 text-2xl font-mono">{active.startedAt ? fmt(secs) : '··:··'}</p>
          {status && <p className="mt-1 text-sm text-white/60">{status}</p>}
          <div className="mt-4 flex gap-3">
            <button onClick={toggleMute} className="rounded-full bg-white/10 px-5 py-2 text-sm font-semibold">{muted ? 'Unmute' : 'Mute'}</button>
            <button onClick={() => leave(true, active.id)} className="rounded-full bg-red-600 px-5 py-2 text-sm font-semibold">End call</button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <button onClick={() => { setAvailable(a => !a); if (!available) beep(); }} className={`rounded-full px-5 py-2 text-sm font-bold ${available ? 'bg-[#00A082] text-white' : 'bg-slate-200 text-slate-700'}`}>{available ? 'Available: taking calls' : 'Not available'}</button>
            <span className="text-xs text-slate-500">{available ? `Queues: ${queue?.queues.map(q => q.label).join(', ') || '…'}` : 'Switch on to see ringing calls. Keep this page open.'}</span>
          </div>

          {available && <div className="space-y-2">{(queue?.ringing ?? []).length === 0 && <p className="text-sm text-slate-400">No calls ringing.</p>}{queue?.ringing.map(c => (
            <div key={c.id} className="flex items-center justify-between rounded-xl bg-amber-50 p-4 ring-1 ring-amber-200"><div><p className="font-bold">{c.callerLabel || 'Incoming call'}</p><p className="text-xs text-slate-500">{c.queueLabel}</p></div><button onClick={() => answer(c.id, c.callerLabel || 'Incoming call')} className="rounded-full bg-[#00A082] px-5 py-2 text-sm font-bold text-white">Answer</button></div>))}</div>}

          <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <p className="font-bold">Test the phone system</p>
            <p className="mb-3 text-sm text-slate-500">Start a test call from one phone or computer, and answer it from another where a second staff member is signed in and Available. Allow the microphone when asked.</p>
            <div className="flex flex-wrap gap-2"><select value={testQueue} onChange={e => setTestQueue(e.target.value)} className="rounded-lg border px-3 py-2 text-sm"><option value="INTERNAL">Internal test (any staff)</option><option value="SUPPORT">Customer support</option><option value="DRIVER_OPS">Driver operations</option><option value="DISPATCH">Dispatch</option></select><button onClick={startTest} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white">Start test call</button></div>
          </div>
        </>
      )}

      <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200"><table className="w-full text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr>{['When', 'Queue', 'From', 'Result', 'Length'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead><tbody>{history.map(h => <tr key={h.id} className="border-t"><td className="whitespace-nowrap px-3 py-2">{new Date(h.startedAt).toLocaleString()}</td><td className="px-3 py-2">{h.queue}</td><td className="px-3 py-2">{h.callerLabel ?? ''}</td><td className="px-3 py-2">{h.status}</td><td className="px-3 py-2">{h.durationSec != null ? fmt(h.durationSec) : ''}</td></tr>)}</tbody></table>{history.length === 0 && <p className="p-4 text-sm text-slate-400">No calls yet.</p>}</div>
    </div>
  );
}
