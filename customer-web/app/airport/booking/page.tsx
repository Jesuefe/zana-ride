'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, CalendarPlus, MessageCircle, Phone } from 'lucide-react';
import { savedMomoNumbers } from '../../../lib/api/rentals';
import { PayMethodTabs, WalletPayCard, WalletQuote } from '../../../components/PayMethod';
import ChatPanel from '../../../components/ChatPanel';
import VoiceCall from '../../../components/VoiceCall';
import { AirportBooking, addToCalendar, airportPayQuote, payAirportWithWallet, airportPayStatus, cancelAirportRide, errText, fmtStamp, myAirportRide, rwf, startAirportPayment } from '../../../lib/api/airport';

const left = (iso: string | null) => {
  if (!iso) return '';
  const m = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

function Inner() {
  const router = useRouter();
  const id = useSearchParams().get('id') ?? '';
  const [b, setB] = useState<AirportBooking | null>(null);
  const [err, setErr] = useState('');
  const [, tick] = useState(0);
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState<{ id: string; phone: string }[]>([]);
  const [stage, setStage] = useState<'form' | 'otp' | 'waiting'>('form');
  const [pinId, setPinId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<{ fee: number; total: number } | null>(null);
  const [wallet, setWallet] = useState<WalletQuote | null>(null);
  const [noMomo, setNoMomo] = useState(false);
  const [method, setMethod] = useState<'wallet' | 'momo'>('wallet');
  const [chat, setChat] = useState(false);
  const [calling, setCalling] = useState(false);

  const load = useCallback(() => myAirportRide(id).then(setB).catch(e => setErr(errText(e, 'Could not load this ride.'))), [id]);
  useEffect(() => { if (!id) return; load(); const p = setInterval(load, 15000); const t = setInterval(() => tick(n => n + 1), 30000); return () => { clearInterval(p); clearInterval(t); }; }, [id, load]);
  useEffect(() => {
    if (b?.status !== 'ACCEPTED') return;
    try { const last = localStorage.getItem('zana-rent-momo'); if (last) setPhone(p => p || last); } catch { /* optional */ }
    airportPayQuote(id).then(q => { setQuote({ fee: q.fee, total: q.total }); setWallet(q.wallet); setNoMomo(!!q.momoUnavailable); setMethod(q.wallet.enough || q.momoUnavailable ? 'wallet' : 'momo'); }).catch(() => {});
    savedMomoNumbers().then(r => { setSaved(r); setPhone(p => p || r[0]?.phone || ''); }).catch(() => {});
  }, [b?.status, id]);
  useEffect(() => { if (b?.status === 'ACCEPTED' && b.payState === 'PENDING' && stage === 'form') setStage('waiting'); }, [b?.status, b?.payState, stage]);
  useEffect(() => {
    if (stage !== 'waiting' || !id) return;
    let stopped = false;
    const t = setInterval(async () => {
      try {
        const r = await airportPayStatus(id);
        if (stopped) return;
        if (r.status === 'paid') { setStage('form'); await load(); }
        else if (r.status === 'failed') { setStage('form'); setErr('The payment was not approved. You can try again.'); }
      } catch { /* keep trying */ }
    }, 3000);
    return () => { stopped = true; clearInterval(t); };
  }, [stage, id, load]);

  const pay = async (withCode = false) => {
    setErr('');
    if (!/^\+?[0-9]{9,15}$/.test(phone.trim())) { setErr('Enter a valid mobile money number.'); return; }
    setBusy(true);
    try {
      const r = await startAirportPayment(id, { phone: phone.trim(), ...(withCode ? { pinId, pin: code.trim() } : {}) });
      if (r.otpRequired && r.pinId) { setPinId(r.pinId); setCode(''); setStage('otp'); return; }
      try { localStorage.setItem('zana-rent-momo', phone.trim()); } catch { /* optional */ }
      if (r.status === 'paid') { setStage('form'); await load(); } else setStage('waiting');
    } catch (e) { setErr(errText(e, 'Could not reach the payment provider.')); } finally { setBusy(false); }
  };
  const payWallet = async () => {
    setErr(''); setBusy(true);
    try { await payAirportWithWallet(id); await load(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const cancel = async () => {
    if (!window.confirm('Cancel this airport ride?')) return;
    setErr(''); try { await cancelAirportRide(id); await load(); } catch (e) { setErr(errText(e)); }
  };

  if (!id) return <p className="p-6 text-sm">No ride selected.</p>;
  const total = b ? (b.status === 'ACCEPTED' ? (method === 'wallet' ? (wallet?.total ?? b.price) : (quote?.total ?? b.price)) : b.paidAmount || b.price) : 0;
  const first = b?.driver?.name.split(' ')[0] ?? 'Your driver';
  const dir = b?.direction === 'TO_AIRPORT' ? 'To the airport' : 'From the airport';

  return (
    <main className="min-h-screen bg-[#fbf9f3] px-4 pb-40 pt-12 text-[#17342b]">
      <div className="flex items-center gap-3">
        <button onClick={() => router.push('/airport/mine')} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full border border-[#e3e8e2] bg-white"><ArrowLeft size={18} /></button>
        <h1 className="text-xl font-extrabold">{b?.status === 'PAID' ? 'Ride booked' : b?.status === 'ACCEPTED' ? 'Driver accepted' : 'Airport ride'}</h1>
      </div>
      {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{err}</p>}
      {!b && !err && <p className="mt-6 text-sm text-gray-500">Loading…</p>}
      {b && (
        <>
          {b.status === 'REQUESTED' && (
            <div className="mt-4 rounded-2xl bg-[#17342b] p-4 text-white">
              <div className="text-[10px] font-extrabold tracking-[2px] text-[#9fd8c0]">WAITING FOR {first.toUpperCase()}</div>
              <div className="mt-1 text-3xl font-extrabold">{left(b.answerBy)} left</div>
              <p className="mt-1 text-xs text-[#d4eadf]">If {first} cannot accept in time, we send your request to the next airport driver for you. You pay nothing until someone accepts.</p>
            </div>
          )}
          {b.status === 'ACCEPTED' && (
            <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center">
              <div className="text-4xl">✅</div>
              <div className="mt-1 text-xl font-extrabold">{first} said yes</div>
              <p className="mt-1 text-xs text-[#145c44]">Pay within {left(b.payBy)} to confirm your ride.</p>
            </div>
          )}
          {b.status === 'PAID' && (
            <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center">
              <div className="text-4xl">✈️</div>
              <div className="mt-1 text-xl font-extrabold">You are booked</div>
              <p className="mt-1 text-xs text-[#145c44]">{first} will pick you up. You get reminders 24 hours, 6 hours, 2 hours and 30 minutes before.</p>
            </div>
          )}
          {b.status === 'COMPLETED' && <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center"><div className="text-4xl">🎉</div><div className="mt-1 text-xl font-extrabold">Ride finished</div></div>}
          {['NO_DRIVER', 'EXPIRED', 'CANCELLED'].includes(b.status) && (
            <div className="mt-4 rounded-2xl bg-gray-100 p-4 text-center">
              <div className="text-lg font-extrabold">{b.status === 'NO_DRIVER' ? 'No driver could take this ride' : b.status === 'EXPIRED' ? 'The payment time ran out' : 'Cancelled'}</div>
              {b.cancelReason && <p className="mt-1 text-xs text-gray-600">{b.cancelReason}</p>}
              {b.paidAmount > 0 && <p className="mt-1 text-xs text-gray-600">Any refund is sent back to your mobile money number.</p>}
              <Link href="/airport" className="mt-3 inline-block rounded-full bg-[#00A082] px-5 py-2.5 text-xs font-extrabold text-white">Book another ride</Link>
            </div>
          )}

          <div className="mt-3 rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
            <div className="text-[11px] font-extrabold tracking-widest text-[#5d6f67]">{dir.toUpperCase()} · {fmtStamp(b.startAt)}</div>
            <p className="mt-1.5 text-sm font-bold">{b.pickupAddress}</p>
            <p className="text-xs text-[#5d6f67]">to</p>
            <p className="text-sm font-bold">{b.dropoffAddress}</p>
            <p className="mt-1.5 text-xs text-[#5d6f67]">{b.passengers} {b.passengers === 1 ? 'passenger' : 'passengers'} · {b.bags} {b.bags === 1 ? 'bag' : 'bags'}{b.flightNo ? ` · Flight ${b.flightNo}` : ''}</p>
          </div>
          {b.driver && ['REQUESTED', 'ACCEPTED', 'PAID', 'COMPLETED'].includes(b.status) && (
            <div className="mt-3 flex items-center gap-3 rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#17342b] font-extrabold text-white">
                {b.driver.photoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={b.driver.photoUrl} alt="" className="h-full w-full object-cover" /> : b.driver.name.split(' ').map(w => w[0]).slice(0, 2).join('')}
              </span>
              <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{b.driver.name}</b><span className="block truncate text-xs text-[#5d6f67]">{b.driver.car} · {b.driver.plate}</span></span>
              {b.status === 'PAID' && b.driver.phone && <a href={`tel:${b.driver.phone}`} aria-label="Call driver" className="flex h-11 w-11 items-center justify-center rounded-full bg-[#e4f2ec] text-[#145c44]"><Phone size={18} /></a>}
            </div>
          )}
          <div className="mt-3 divide-y divide-[#eef1ec] rounded-2xl border border-[#e3e8e2] bg-white px-3.5 text-sm">
            <div className="flex items-center justify-between py-2.5"><span className="text-xs text-gray-500">Fixed price</span><b>{rwf(b.price)}</b></div>
            {(b.status === 'ACCEPTED' ? (method === 'momo' ? quote?.fee : 0) : b.payFee) ? <div className="flex items-center justify-between py-2.5"><span className="text-xs text-gray-500">Mobile money fee</span><b>{rwf(b.status === 'ACCEPTED' ? quote!.fee : b.payFee)}</b></div> : null}
            {['ACCEPTED', 'PAID', 'COMPLETED'].includes(b.status) && <div className="flex items-center justify-between py-2.5"><span className="text-xs text-gray-500">{b.status === 'ACCEPTED' ? 'Total you pay now' : 'Total you paid'}</span><b>{rwf(total)}</b></div>}
          </div>

          {b.status === 'ACCEPTED' && (
            <div className="mt-4 space-y-2">
              {stage === 'waiting' && (
                <div className="rounded-2xl bg-[#17342b] p-4 text-center text-white">
                  <div className="text-sm font-extrabold">Approve the payment on your phone</div>
                  <p className="mt-1 text-xs text-[#d4eadf]">We sent a request for {rwf(total)} to {phone || 'your mobile money number'}. Enter your PIN to approve it. This page updates by itself.</p>
                </div>
              )}
              {stage === 'otp' && (
                <div className="rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
                  <p className="text-xs text-gray-600">We sent a code by SMS to {phone}. Type it here to continue.</p>
                  <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" placeholder="------" className="mt-3 w-full rounded-xl border border-[#e3e8e2] px-3 py-3 text-center text-xl font-extrabold tracking-[6px]" />
                  <button onClick={() => pay(true)} disabled={busy || code.trim().length < 4} className="mt-3 w-full rounded-full bg-[#00A082] py-3.5 text-sm font-extrabold text-white disabled:opacity-40">{busy ? 'Please wait…' : 'Confirm and pay'}</button>
                  <button onClick={() => pay(false)} disabled={busy} className="mt-2 w-full py-2 text-xs font-extrabold text-[#145c44] disabled:opacity-40">Send a new code</button>
                </div>
              )}
              {stage === 'form' && <PayMethodTabs method={method} onChange={setMethod} wallet={wallet} momoUnavailable={noMomo} />}
              {stage === 'form' && method === 'wallet' && <WalletPayCard wallet={wallet} price={b.price} busy={busy} onPay={payWallet} />}
              {stage === 'form' && method === 'momo' && (
                <div className="rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
                  <label className="text-[11px] font-extrabold tracking-[1.5px] text-gray-500">PAY WITH MOBILE MONEY</label>
                  {saved.length > 1 && <div className="mt-2 flex flex-wrap gap-2">{saved.map(n => <button key={n.id} type="button" onClick={() => setPhone(n.phone)} className={`rounded-full border px-3 py-1 text-xs font-bold ${phone === n.phone ? 'border-[#00A082] bg-[#e4f2ec]' : 'border-[#e3e8e2]'}`}>{n.phone}</button>)}</div>}
                  <input value={phone} onChange={e => setPhone(e.target.value.replace(/[^0-9+]/g, ''))} inputMode="tel" placeholder="07XXXXXXXX" className="mt-2 w-full rounded-xl border border-[#e3e8e2] px-3 py-3 text-base font-bold" />
                  <button onClick={() => pay(false)} disabled={busy || !quote} className="mt-3 w-full rounded-full bg-[#00A082] py-3.5 text-sm font-extrabold text-white disabled:opacity-40">{busy ? 'Please wait…' : quote ? `Pay ${rwf(total)}` : 'Getting your price…'}</button>
                </div>
              )}
              <button onClick={cancel} disabled={stage === 'waiting'} className="w-full py-2 text-sm font-extrabold text-red-600 disabled:opacity-30">Cancel ride</button>
            </div>
          )}
          {['ACCEPTED', 'PAID'].includes(b.status) && b.driver && (
            <div className="mt-3 flex gap-2">
              <button onClick={() => setChat(true)} className="flex flex-1 items-center justify-center gap-2 rounded-full border border-[#cfd8d1] bg-white py-3 text-sm font-extrabold"><MessageCircle size={17} />Chat</button>
              <button onClick={() => setCalling(true)} className="flex flex-1 items-center justify-center gap-2 rounded-full border border-[#cfd8d1] bg-white py-3 text-sm font-extrabold"><Phone size={17} />Call</button>
            </div>
          )}
          {b.status === 'REQUESTED' && <button onClick={cancel} className="mt-4 w-full rounded-full border border-red-200 bg-white py-3.5 text-sm font-extrabold text-red-600">Cancel request</button>}
          {b.status === 'PAID' && (
            <div className="mt-4 space-y-2">
              <button onClick={() => addToCalendar(id).catch(e => setErr(errText(e)))} className="flex w-full items-center justify-center gap-2 rounded-full border border-[#cfd8d1] bg-white py-3.5 text-sm font-extrabold"><CalendarPlus size={18} />Add to my calendar</button>
              <button onClick={cancel} className="w-full py-2 text-sm font-extrabold text-red-600">Cancel ride</button>
              <p className="text-center text-[11px] text-gray-500">Free until 24 hours before pick-up. After that a small fee goes to your driver and the rest is sent back to your mobile money number.</p>
            </div>
          )}
        </>
      )}
      {chat && <ChatPanel context="airport" contextId={id} onClose={() => setChat(false)} />}
      {calling && <VoiceCall airportId={id} participantLabel={first} onClose={() => setCalling(false)} />}
    </main>
  );
}

export default function AirportBookingPage() {
  return <Suspense fallback={<p className="p-6 text-sm">Loading…</p>}><Inner /></Suspense>;
}
