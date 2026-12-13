'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { io, type Socket } from 'socket.io-client';
import { Phone, PhoneOff } from 'lucide-react';
import { api, getToken } from '../lib/api/client';
import { useLang } from '../lib/LangContext';
import { haptic, stopHaptic } from '../lib/haptics';
import VoiceCall from './VoiceCall';
import { callAlertsPermission, ensureCallAlerts } from '../lib/webPush';
import { registerNativePush } from '../lib/nativePush';

// One place in the whole app that answers incoming calls. It lives in the
// root layout, so a driver's call rings on whatever screen the passenger is
// on, not only the tracking screen. When the app is closed or in the
// background, the service worker shows a ringing push notification instead
// (see public/sw.js) and tapping it opens the app straight into this screen.

type Incoming = { callId: string; callerName: string };
type Active = { callId: string; roomName: string; wsUrl: string; token: string; label: string };

const RING_VIBRATION = [700, 400, 700, 1200];
const PUBLIC = ['/login', '/signup', '/verify', '/onboarding', '/login-code', '/forgot-password'];

export default function IncomingCallHost() {
  const { t } = useLang();
  const pathname = usePathname();
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [askAlerts, setAskAlerts] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const ringRef = useRef<HTMLAudioElement | null>(null);
  const vibrateTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const toneTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopRinging = useCallback(() => {
    try { ringRef.current?.pause(); } catch {}
    ringRef.current = null;
    if (vibrateTimer.current) clearInterval(vibrateTimer.current);
    vibrateTimer.current = null;
    if (toneTimer.current) clearInterval(toneTimer.current);
    toneTimer.current = null;
    stopHaptic();
    try { (window as any).__zanaRingtone?.pause(); } catch {}
  }, []);

  // A synthesized two-tone ring, used only if the mp3 can't start (some
  // browsers block <audio> until the page has been touched once).
  const fallbackTone = useCallback(() => {
    try {
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx: AudioContext = audioCtxRef.current ?? new Ctx();
      audioCtxRef.current = ctx;
      void ctx.resume?.();
      const burst = () => {
        const now = ctx.currentTime;
        [0, 0.45].forEach((offset) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = 440;
          const osc2 = ctx.createOscillator();
          osc2.frequency.value = 480;
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.25, now + offset + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.4);
          osc.connect(gain); osc2.connect(gain); gain.connect(ctx.destination);
          osc.start(now + offset); osc2.start(now + offset);
          osc.stop(now + offset + 0.42); osc2.stop(now + offset + 0.42);
        });
      };
      burst();
      toneTimer.current = setInterval(burst, 2500);
    } catch {}
  }, []);

  const startRinging = useCallback(() => {
    stopRinging();
    try {
      const audio = new Audio('/ringtone.mp3');
      audio.loop = true;
      audio.volume = 1;
      ringRef.current = audio;
      audio.play().catch(() => { ringRef.current = null; fallbackTone(); });
    } catch { fallbackTone(); }
    try { navigator.vibrate?.(RING_VIBRATION); } catch {}
    vibrateTimer.current = setInterval(() => { try { navigator.vibrate?.(RING_VIBRATION); } catch {} }, 3000);
  }, [fallbackTone, stopRinging]);

  // Unlock audio on the first touch so later rings can play out loud.
  useEffect(() => {
    const unlock = () => {
      try {
        const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (Ctx && !audioCtxRef.current) audioCtxRef.current = new Ctx();
        void audioCtxRef.current?.resume?.();
      } catch {}
      window.removeEventListener('pointerdown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  const showIncoming = useCallback((data: Incoming) => {
    setError('');
    setIncoming(data);
    startRinging();
  }, [startRinging]);

  // Socket: one connection for the life of the signed-in app.
  useEffect(() => {
    const token = getToken();
    if (!token || PUBLIC.includes(pathname)) return;
    if (socketRef.current) return;
    const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'https://zana.ajumalink.com';
    const socket = io(BASE, { auth: { token }, transports: ['websocket'] });
    socketRef.current = socket;

    socket.on('call:incoming', (data: { callId: string; callerName?: string }) => {
      showIncoming({ callId: data.callId, callerName: data.callerName || t('Your driver') });
    });
    const clear = () => { stopRinging(); setIncoming(null); };
    socket.on('call:missed', clear);
    socket.on('call:cancelled', clear);
    socket.on('call:declined', clear);
    socket.on('call:ended', () => { clear(); setActive(null); });
    socket.on('trip:cancelled', () => { clear(); setActive(null); });

    void ensureCallAlerts(false);
    void registerNativePush();

    return () => { socket.disconnect(); socketRef.current = null; stopRinging(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname === '/login']);

  // While a ride is being tracked, offer call alerts once if the browser
  // hasn't been asked yet: the driver usually calls at pickup.
  useEffect(() => {
    if (pathname !== '/tracking') { setAskAlerts(false); return; }
    let dismissed = false;
    try { dismissed = window.localStorage.getItem('zana_call_alerts_dismissed') === '1'; } catch {}
    setAskAlerts(!dismissed && callAlertsPermission() === 'default');
  }, [pathname]);

  const enableAlerts = async () => {
    setAskAlerts(false);
    await ensureCallAlerts(true);
  };
  const dismissAlerts = () => {
    setAskAlerts(false);
    try { window.localStorage.setItem('zana_call_alerts_dismissed', '1'); } catch {}
  };

  // Opened from a call notification: /?call=<id>&caller=<name>
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const callId = params.get('call');
    if (!callId) return;
    const callerName = params.get('caller') || t('Your driver');
    const answerNow = params.get('answer') === '1';
    const declineNow = params.get('decline') === '1';
    params.delete('call'); params.delete('caller'); params.delete('answer'); params.delete('decline');
    const qs = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
    // Answer pressed on the ringing notification: go straight into the call.
    if (declineNow) {
      api.post(`/calls/${callId}/decline`).catch(() => {});
      return;
    }
    if (answerNow) {
      api.post<{ callId: string; roomName: string; wsUrl: string; token: string }>(`/calls/${callId}/accept`)
        .then((res) => setActive({ ...res, label: callerName }))
        .catch(() => showIncoming({ callId, callerName }));
      return;
    }
    // Only ring if the call is still waiting to be answered.
    api.get<{ status: string }>(`/calls/${callId}`)
      .then((c) => { if (c?.status === 'RINGING') showIncoming({ callId, callerName }); })
      .catch(() => showIncoming({ callId, callerName }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Messages from the service worker (notification tapped while app open).
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'call:open' && e.data.callId) showIncoming({ callId: e.data.callId, callerName: e.data.callerName || t('Your driver') });
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [showIncoming, t]);

  const decline = async () => {
    if (!incoming) return;
    haptic('tap');
    stopRinging();
    const id = incoming.callId;
    setIncoming(null);
    await api.post(`/calls/${id}/decline`).catch(() => {});
  };

  const answer = async () => {
    if (!incoming) return;
    setBusy(true);
    stopRinging();
    haptic('success');
    try {
      const res = await api.post<{ callId: string; roomName: string; wsUrl: string; token: string }>(`/calls/${incoming.callId}/accept`);
      setActive({ ...res, label: incoming.callerName });
      setIncoming(null);
    } catch (e: any) {
      setError(e?.message || t('This call has ended.'));
      setTimeout(() => { setIncoming(null); setError(''); }, 2500);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {askAlerts && !incoming && !active && (
        <div className="fixed inset-x-3 bottom-24 z-[90] rounded-2xl bg-gray-900 p-4 text-white shadow-2xl">
          <p className="text-sm font-bold">{t('Hear your driver call, even with Zana closed')}</p>
          <p className="mt-1 text-xs text-white/70">{t('Allow notifications so your phone rings when your driver calls.')}</p>
          <div className="mt-3 flex gap-2">
            <button onClick={enableAlerts} className="flex-1 rounded-xl bg-[#00A082] py-2.5 text-sm font-bold">{t('Turn on call alerts')}</button>
            <button onClick={dismissAlerts} className="rounded-xl px-3 py-2.5 text-sm text-white/70">{t('Not now')}</button>
          </div>
        </div>
      )}
      {incoming && (
        <div role="alertdialog" aria-live="assertive" aria-label={t('Incoming call')} className="fixed inset-0 z-[100] flex flex-col items-center justify-between bg-gradient-to-b from-[#00A082] to-[#006B57] px-8 pb-16 pt-24 text-white">
          <div className="flex flex-col items-center text-center">
            <p className="text-sm font-semibold text-white/80">{t('Zana call')}</p>
            <div className="relative mt-10 flex h-28 w-28 items-center justify-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-white/25" aria-hidden />
              <span className="absolute inset-3 rounded-full bg-white/15" aria-hidden />
              <span className="relative flex h-20 w-20 items-center justify-center rounded-full bg-white text-3xl font-black text-[#00A082]">
                {incoming.callerName.trim().charAt(0).toUpperCase() || 'Z'}
              </span>
            </div>
            <h2 className="mt-8 text-3xl font-black">{incoming.callerName}</h2>
            <p className="mt-2 text-base text-white/85">{t('is calling you')}</p>
            {error && <p className="mt-4 rounded-xl bg-black/25 px-4 py-2 text-sm">{error}</p>}
          </div>
          <div className="flex w-full max-w-xs items-center justify-between">
            <button onClick={decline} disabled={busy} className="flex flex-col items-center gap-2" aria-label={t('Decline')}>
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500 shadow-lg active:scale-95"><PhoneOff size={28} /></span>
              <span className="text-sm font-semibold">{t('Decline')}</span>
            </button>
            <button onClick={answer} disabled={busy} className="flex flex-col items-center gap-2" aria-label={t('Answer')}>
              <span className="flex h-16 w-16 animate-bounce items-center justify-center rounded-full bg-white text-[#00A082] shadow-lg active:scale-95"><Phone size={28} /></span>
              <span className="text-sm font-semibold">{busy ? t('Connecting…') : t('Answer')}</span>
            </button>
          </div>
        </div>
      )}
      {active && (
        <VoiceCall
          incomingCallId={active.callId}
          roomName={active.roomName}
          wsUrl={active.wsUrl}
          token={active.token}
          participantLabel={active.label}
          onClose={() => setActive(null)}
        />
      )}
    </>
  );
}
