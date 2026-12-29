'use client';

import { useEffect, useRef, useState } from 'react';
import { Heart, Loader2 } from 'lucide-react';
import { useLang } from '../lib/LangContext';
import { ApiError } from '../lib/api/client';
import { fetchWallet } from '../lib/api/trips';
import { checkTip, sendTip, tipChoices, type TipJobStatus } from '../lib/api/tips';

// Optional thank-you shown after a ride or delivery is rated. 100% goes to the
// driver: no commission and no processing fee.
export default function TipPanel({
  job, status, driverName, onFinished, plan = false,
}: {
  job: { tripId?: string; deliveryId?: string };
  status: TipJobStatus;
  driverName: string;
  onFinished: () => void;
  /** During the ride: choose now, paid from the wallet when the ride ends. */
  plan?: boolean;
}) {
  const choices = tipChoices(status.fare, status.presets, status.min);
  const { t } = useLang();
  const [amount, setAmount] = useState<number>(choices[1]?.amount ?? choices[0]?.amount ?? 1000);
  const [custom, setCustom] = useState('');
  const [method, setMethod] = useState<'WALLET' | 'MOBILE_MONEY'>('WALLET');
  const [anonymous, setAnonymous] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [phone, setPhone] = useState('');
  const [stage, setStage] = useState<'form' | 'otp' | 'waiting' | 'done'>('form');
  const [pinId, setPinId] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    fetchWallet().then(w => { setBalance(w.balance); if (w.balance < amount) setMethod('MOBILE_MONEY'); }).catch(() => setMethod('MOBILE_MONEY'));
    return () => { if (timer.current) clearInterval(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = custom.trim() ? Math.round(Number(custom)) : amount;
  const valid = Number.isFinite(value) && value >= status.min && value <= status.max;
  const fmt = (n: number) => `RWF ${n.toLocaleString('en-US')}`;

  const finish = () => { setStage('done'); setTimeout(onFinished, 1800); };

  const watch = (tipId: string) => {
    setStage('waiting');
    let tries = 0;
    timer.current = setInterval(async () => {
      tries += 1;
      try {
        const r = await checkTip(tipId);
        if (r.status === 'completed') { if (timer.current) clearInterval(timer.current); finish(); }
        else if (r.status === 'failed') { if (timer.current) clearInterval(timer.current); setStage('form'); setError(t('Could not send the tip. Try again.')); }
      } catch { /* keep watching */ }
      if (tries > 60) { if (timer.current) clearInterval(timer.current); onFinished(); }
    }, 3000);
  };

  const submit = async (withCode = false) => {
    setError('');
    if (!valid) { setError(`${fmt(status.min)} – ${fmt(status.max)}`); return; }
    if (!plan && method === 'MOBILE_MONEY' && !/^\+?[0-9]{9,15}$/.test(phone.trim())) { setError(t('Enter a valid mobile money number.')); return; }
    setBusy(true);
    try {
      const r = await sendTip({
        ...job, amount: value, method: plan ? 'WALLET' : method, anonymous,
        ...(!plan && method === 'MOBILE_MONEY' ? { phone: phone.trim() } : {}),
        ...(withCode ? { otp: { pinId, pin: pin.trim() } } : {}),
      });
      if (r.otpRequired && r.pinId) { setPinId(r.pinId); setPin(''); setStage('otp'); return; }
      if (r.status === 'completed' || r.status === 'planned') finish();
      else if (r.tipId) watch(r.tipId);
    } catch (e) {
      const m = e instanceof ApiError ? e.message : '';
      setError(/Insufficient/i.test(m) ? t('Not enough wallet balance') : t('Could not send the tip. Try again.'));
    } finally { setBusy(false); }
  };

  if (stage === 'done') {
    return (
      <div className="py-6 text-center">
        <Heart size={36} className="mx-auto mb-2 fill-zana-primary text-zana-primary" />
        <p className="font-bold text-gray-900">{plan ? t("Tip set. We'll send it after your ride.") : t('Tip sent. Thank you!')}</p>
      </div>
    );
  }
  if (stage === 'waiting') {
    return (
      <div className="py-6 text-center">
        <Loader2 size={28} className="mx-auto mb-3 animate-spin text-zana-primary" />
        <p className="text-sm font-semibold text-gray-700">{t('Approve the payment on your phone…')}</p>
      </div>
    );
  }
  if (stage === 'otp') {
    return (
      <div className="pt-2">
        <label className="mb-1 block text-xs font-bold text-gray-500">{t('Confirmation code')}</label>
        <input value={pin} onChange={e => setPin(e.target.value)} inputMode="numeric" className="mb-3 w-full rounded-xl border border-gray-200 px-3 py-3 text-sm outline-none focus:border-zana-primary" />
        {error && <p className="mb-2 text-xs font-semibold text-red-600">{error}</p>}
        <button onClick={() => submit(true)} disabled={busy || pin.trim().length < 3} className="w-full rounded-xl bg-zana-primary py-3 text-sm font-bold text-white disabled:opacity-40">{t('Send tip')}</button>
      </div>
    );
  }

  return (
    <div className="pt-1">
      <p className="text-center text-sm font-bold text-gray-900">{plan ? t('Tip') : t('Thank your driver')} <span className="text-zana-primary">{driverName}</span></p>
      <p className="mb-3 text-center text-xs text-gray-500">{t('100% goes to your driver')}</p>
      <div className="mb-2 flex gap-2">
        {choices.map(c => (
          <button key={c.amount} onClick={() => { setAmount(c.amount); setCustom(''); }}
            className={`flex-1 rounded-xl border py-2 text-sm font-bold leading-tight ${!custom && amount === c.amount ? 'border-zana-primary bg-zana-primary text-white' : 'border-gray-200 text-gray-700'}`}>
            {c.amount.toLocaleString('en-US')}
            {c.pct && <span className="block text-[10px] font-semibold opacity-70">{c.pct}%</span>}
          </button>
        ))}
      </div>
      <input value={custom} onChange={e => setCustom(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" placeholder={t('Custom amount')}
        className="mb-3 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-zana-primary" />

      {plan ? (
        <p className="mb-3 text-xs text-gray-500">{t("We'll deliver your tip after the ride")}{balance !== null ? ` · ${t('Wallet')}: ${fmt(balance)}` : ''}</p>
      ) : (
      <div className="mb-3 flex gap-2 text-xs font-bold">
        <button onClick={() => setMethod('WALLET')} className={`flex-1 rounded-xl border py-2 ${method === 'WALLET' ? 'border-zana-primary text-zana-primary' : 'border-gray-200 text-gray-500'}`}>
          {t('Pay from wallet')}{balance !== null ? ` (${fmt(balance)})` : ''}
        </button>
        <button onClick={() => setMethod('MOBILE_MONEY')} className={`flex-1 rounded-xl border py-2 ${method === 'MOBILE_MONEY' ? 'border-zana-primary text-zana-primary' : 'border-gray-200 text-gray-500'}`}>
          {t('Pay with mobile money')}
        </button>
      </div>
      )}
      {!plan && method === 'MOBILE_MONEY' && (
        <input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" placeholder={t('Mobile money number')}
          className="mb-3 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-zana-primary" />
      )}
      <label className="mb-3 flex items-center gap-2 text-xs text-gray-600">
        <input type="checkbox" checked={anonymous} onChange={e => setAnonymous(e.target.checked)} /> {t('Send anonymously')}
      </label>
      {error && <p className="mb-2 text-xs font-semibold text-red-600">{error}</p>}
      <button onClick={() => submit(false)} disabled={busy || !valid} className="flex w-full items-center justify-center gap-2 rounded-xl bg-zana-primary py-3 text-sm font-bold text-white disabled:opacity-40">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Heart size={16} />} {t('Send tip')}{valid ? ` · ${fmt(value)}` : ''}
      </button>
      <button onClick={onFinished} className="mt-2 w-full py-2 text-center text-sm font-semibold text-gray-400">{plan ? t('Not now') : t('No tip')}</button>
    </div>
  );
}
