'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { io, type Socket } from 'socket.io-client';
import { CheckCircle2, Loader2, X, XCircle } from 'lucide-react';
import { api, getToken } from '../lib/api/client';
import { useLang } from '../lib/LangContext';

// Opens anywhere in the app when a driver asks to be paid at the end of a ride.
// The customer picks their own number, confirms the one-time code and approves on their phone.

type Kind = 'ride' | 'order' | 'delivery';
type Req = { kind: Kind; id: string; amount: number; phone?: string; driverName?: string | null };
const BASE_PATH: Record<Kind, string> = { ride: '/rides', order: '/orders', delivery: '/deliveries' };
type Stage = 'form' | 'otp' | 'waiting' | 'paid' | 'failed' | 'refunded';
const PUBLIC = ['/login', '/signup', '/verify', '/onboarding', '/login-code', '/forgot-password'];

export default function PaymentRequestHost() {
  const { t } = useLang();
  const pathname = usePathname();
  const [req, setReq] = useState<Req | null>(null);
  const [stage, setStage] = useState<Stage>('form');
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState<{ id: string; phone: string }[]>([]);
  const [otpId, setOtpId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const socketRef = useRef<Socket | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stageRef = useRef<Stage>('form');
  stageRef.current = stage;

  const stopPoll = () => { if (pollRef.current) clearInterval(pollRef.current); pollRef.current = null; };

  const open = useCallback((r: Req) => {
    setReq(prev => {
      if (prev?.id === r.id && prev?.kind === r.kind) return prev;
      setStage('form'); setError(''); setOtpId(''); setCode('');
      setPhone(r.phone ?? '');
      return r;
    });
    api.get<{ id: string; phone: string }[]>('/wallet/saved-numbers').then(setSaved).catch(() => {});
  }, []);

  const check = useCallback(async () => {
    if (req) return;
    for (const kind of ['ride', 'order', 'delivery'] as Kind[]) {
      try {
        const r: any = await api.get<any>(`${BASE_PATH[kind]}/payment-request`);
        if (r && Number(r.amount) > 0 && (r.tripId || r.id)) { open({ kind, id: r.tripId ?? r.id, amount: Number(r.amount), phone: r.phone, driverName: r.driverName }); return; }
      } catch { /* ignore */ }
    }
  }, [open, req]);
  const checkRef = useRef(check);
  checkRef.current = check;

  useEffect(() => {
    const token = getToken();
    if (!token || PUBLIC.some(p => pathname?.startsWith(p)) || socketRef.current) return;
    const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'https://zana.ajumalink.com';
    const socket = io(BASE, { auth: { token }, transports: ['websocket'] });
    socketRef.current = socket;
    socket.on('payment:requested', (d: any) => open({ kind: 'ride', id: d.tripId, amount: d.amount, driverName: d.driverName }));
    socket.on('payment:confirmed', () => { if (stageRef.current !== 'form' || true) { stopPoll(); setStage('paid'); } });
    checkRef.current();
    const again = setInterval(() => { if (!document.hidden) checkRef.current(); }, 30000);
    const onCheck = () => { setTimeout(() => checkRef.current(), 400); };
    window.addEventListener('zana:check-payment', onCheck);
    return () => { window.removeEventListener('zana:check-payment', onCheck); clearInterval(again); socket.disconnect(); socketRef.current = null; stopPoll(); };
  }, [pathname, open]);

  const watch = (kind: Kind, id: string) => {
    setStage('waiting'); setElapsed(0); stopPoll();
    let n = 0;
    pollRef.current = setInterval(async () => {
      n++; setElapsed(n * 3);
      try {
        const url = kind === 'ride' ? `/rides/${id}/momo-status` : `${BASE_PATH[kind]}/${id}/payment-status`;
        const r = await api.get<{ paid?: boolean; status?: string }>(url);
        if (r.paid || r.status === 'confirmed') { stopPoll(); setStage('paid'); }
        else if (r.status === 'failed') { stopPoll(); setStage('failed'); }
        else if (r.status === 'refunded') { stopPoll(); setStage('refunded'); }
      } catch { /* keep polling */ }
      if (n > 60) { stopPoll(); setStage('failed'); setError(t('We could not confirm the payment. If you approved it, it will still be recorded.')); }
    }, 3000);
  };

  const pay = async (withCode: boolean) => {
    if (!req) return;
    setBusy(true); setError('');
    try {
      const res = await api.post<any>(`${BASE_PATH[req.kind]}/${req.id}/pay-momo`, { phone: phone.trim(), ...(withCode ? { otpPinId: otpId, otpPin: code.trim() } : {}) });
      if (res?.otpRequired) { setOtpId(res.pinId); setCode(''); setStage('otp'); return; }
      watch(req.kind, req.id);
    } catch (e: any) {
      setError(String(e?.message ?? '').replace('MOMO_CHARGE_FAILED:', '').trim() || t('Could not start the payment. Try again.'));
    } finally { setBusy(false); }
  };

  const close = () => { stopPoll(); setReq(null); setStage('form'); };
  if (!req || PUBLIC.some(p => pathname?.startsWith(p))) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/55">
      <div className="w-full max-w-lg rounded-t-3xl bg-white p-6 pb-8">
        <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-gray-200" />
        {stage === 'form' && (<>
          <div className="mb-1 flex items-start justify-between">
            <div>
              <p className="text-xl font-black text-gray-900">{req.kind === 'ride' ? t('Pay for your ride') : req.kind === 'order' ? t('Pay for your order') : t('Pay for your delivery')}</p>
              <p className="mt-1 text-sm text-gray-500">{req.kind !== 'ride' ? t('Amount to pay') + ':' : req.driverName ? `${req.driverName} ${t('is asking for')}` : t('Your driver is asking for')} <b className="text-zana-primary">{req.amount.toLocaleString()} RWF</b></p>
            </div>
            <button onClick={close} aria-label={t('Close')} className="rounded-full bg-gray-100 p-2"><X size={16} /></button>
          </div>
          <p className="mb-2 mt-5 text-xs font-bold uppercase tracking-wide text-gray-500">{t('Pay from')}</p>
          <div className="space-y-2">
            {saved.map(n => (
              <button key={n.id} onClick={() => setPhone(n.phone)} className={`flex w-full items-center gap-2 rounded-xl border px-3 py-3 text-left ${phone === n.phone ? 'border-zana-primary bg-zana-primary/5' : 'border-gray-200'}`}>
                <span className={`h-4 w-4 rounded-full border-2 ${phone === n.phone ? 'border-zana-primary bg-zana-primary' : 'border-gray-300'}`} />
                <span className="text-sm font-semibold text-gray-900">{n.phone}</span>
              </button>
            ))}
            <input value={phone} onChange={e => setPhone(e.target.value.replace(/[^0-9+]/g, ''))} inputMode="tel" placeholder={t('Mobile money number')}
              className="w-full rounded-xl border border-gray-200 px-3 py-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-zana-primary/30" />
          </div>
          {error && <p className="mt-3 text-xs text-red-600">{error}</p>}
          <button onClick={() => pay(false)} disabled={busy || !/^\+?[0-9]{9,15}$/.test(phone.trim())} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-zana-primary py-4 font-black text-white disabled:opacity-40">
            {busy && <Loader2 size={16} className="animate-spin" />}{t('Pay')} {req.amount.toLocaleString()} RWF
          </button>
        </>)}
        {stage === 'otp' && (<>
          <p className="text-xl font-black text-gray-900">{t('Enter the code')}</p>
          <p className="mt-1 text-sm text-gray-500">{t('We sent a code by SMS to')} {phone}.</p>
          <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" placeholder="123456" autoFocus
            className="mt-4 w-full rounded-xl border border-gray-200 px-3 py-3 text-center text-xl font-black tracking-[0.3em] focus:outline-none focus:ring-2 focus:ring-zana-primary/30" />
          {error && <p className="mt-3 text-xs text-red-600">{error}</p>}
          <button onClick={() => pay(true)} disabled={busy || code.length < 4} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-zana-primary py-4 font-black text-white disabled:opacity-40">
            {busy && <Loader2 size={16} className="animate-spin" />}{t('Confirm and pay')}
          </button>
          <button onClick={() => { setStage('form'); setError(''); }} className="mt-3 w-full text-center text-sm text-gray-400">{t('Back')}</button>
        </>)}
        {stage === 'waiting' && (
          <div className="py-4 text-center">
            <Loader2 size={34} className="mx-auto mb-4 animate-spin text-zana-primary" />
            <p className="font-black text-gray-900">{t('Check your phone')}</p>
            <p className="mt-1 text-sm text-gray-500">{t('Approve the')} {req.amount.toLocaleString()} RWF {t('mobile money request sent to')} {phone}.</p>
            <p className="mt-3 text-xs text-gray-400">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</p>
          </div>
        )}
        {stage === 'paid' && (
          <div className="py-4 text-center">
            <CheckCircle2 size={44} className="mx-auto mb-3 text-zana-success" />
            <p className="text-lg font-black text-gray-900">{t('Payment received')}</p>
            <p className="mt-1 text-sm text-gray-500">{req.kind === 'ride' ? t('Thank you for riding with Zana.') : t('Thank you! Your order is confirmed.')}</p>
            <button onClick={close} className="mt-5 w-full rounded-2xl bg-zana-primary py-3.5 font-black text-white">{t('Done')}</button>
          </div>
        )}
        {stage === 'refunded' && (
          <div className="py-4 text-center">
            <p className="text-lg font-black text-gray-900">{t('Order cancelled')}</p>
            <p className="mt-1 text-sm text-gray-500">{t('Your payment is now in your Zana wallet.')}</p>
            <button onClick={close} className="mt-5 w-full rounded-2xl bg-zana-primary py-3.5 font-black text-white">{t('Done')}</button>
          </div>
        )}
        {stage === 'failed' && (
          <div className="py-4 text-center">
            <XCircle size={44} className="mx-auto mb-3 text-zana-error" />
            <p className="text-lg font-black text-gray-900">{t('Payment did not go through')}</p>
            {error && <p className="mt-1 text-sm text-gray-500">{error}</p>}
            <button onClick={() => { setStage('form'); setError(''); }} className="mt-5 w-full rounded-2xl bg-zana-primary py-3.5 font-black text-white">{t('Try again')}</button>
            <button onClick={close} className="mt-2 w-full text-center text-sm text-gray-400">{t('Close')}</button>
          </div>
        )}
      </div>
    </div>
  );
}
