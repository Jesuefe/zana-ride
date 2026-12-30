'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { RentalBooking, cancelRentalBooking, carName, errText, fmtStamp, myRental, rentalPayQuote, payRentalWithWallet, rentalPayStatus, rwf, savedMomoNumbers, startRentalPayment, timeLeft } from '../../../lib/api/rentals';
import { PayMethodTabs, WalletPayCard, WalletQuote } from '../../../components/PayMethod';

function Inner() {
  const router = useRouter();
  const id = useSearchParams().get('id') ?? '';
  const [b, setB] = useState<RentalBooking | null>(null);
  const [err, setErr] = useState('');
  const [, tick] = useState(0);
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState<{ id: string; phone: string }[]>([]);
  const [stage, setStage] = useState<'form' | 'otp' | 'waiting'>('form');
  const [pinId, setPinId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [quote, setQuote] = useState<{ fee: number; total: number } | null>(null);
  const [wallet, setWallet] = useState<WalletQuote | null>(null);
  const [noMomo, setNoMomo] = useState(false);
  const [method, setMethod] = useState<'wallet' | 'momo'>('wallet');

  const load = useCallback(() => myRental(id).then(setB).catch(e => setErr(errText(e, 'Could not load this rental.'))), [id]);
  useEffect(() => { if (!id) return; load(); const p = setInterval(load, 15000); const t = setInterval(() => tick(n => n + 1), 30000); return () => { clearInterval(p); clearInterval(t); }; }, [id, load]);
  useEffect(() => {
    if (b?.status !== 'ACCEPTED') return;
    try { const last = localStorage.getItem('zana-rent-momo'); if (last) setPhone(p => p || last); } catch { /* optional */ }
    rentalPayQuote(id).then(q => { setQuote({ fee: q.fee, total: q.total }); setWallet(q.wallet); setNoMomo(!!q.momoUnavailable); setMethod(q.wallet.enough || q.momoUnavailable ? 'wallet' : 'momo'); }).catch(() => {});
    savedMomoNumbers().then(r => { setSaved(r); setPhone(p => p || r[0]?.phone || ''); }).catch(() => {});
  }, [b?.status, id]);
  // A payment already waiting on the phone (page was reopened): keep watching it.
  useEffect(() => { if (b?.status === 'ACCEPTED' && b.payState === 'PENDING' && stage === 'form') setStage('waiting'); }, [b?.status, b?.payState, stage]);
  useEffect(() => {
    if (stage !== 'waiting' || !id) return;
    let stopped = false;
    const started = Date.now();
    const t = setInterval(async () => {
      try {
        const r = await rentalPayStatus(id);
        if (stopped) return;
        if (r.status === 'paid') { setStage('form'); await load(); }
        else if (r.status === 'failed') { setStage('form'); setErr('The payment was not approved on your phone. You can try again.'); await load(); }
        else if (Date.now() - started > 180000) setSlow(true);
      } catch { /* try again on the next tick */ }
    }, 3000);
    return () => { stopped = true; clearInterval(t); };
  }, [stage, id, load]);

  const pay = async (withCode = false) => {
    setErr(''); setSlow(false);
    if (!/^\+?[0-9]{9,15}$/.test(phone.trim())) { setErr('Enter a valid mobile money number.'); return; }
    setBusy(true);
    try {
      const r = await startRentalPayment(id, { phone: phone.trim(), ...(withCode ? { pinId, pin: code.trim() } : {}) });
      if (r.otpRequired && r.pinId) { setPinId(r.pinId); setCode(''); setStage('otp'); return; }
      try { localStorage.setItem('zana-rent-momo', phone.trim()); } catch { /* optional */ }
      if (r.status === 'paid') { setStage('form'); await load(); } else setStage('waiting');
    } catch (e) { setErr(errText(e, 'Could not reach the payment provider.')); }
    finally { setBusy(false); }
  };
  const payWallet = async () => {
    setErr(''); setBusy(true);
    try { await payRentalWithWallet(id); await load(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const cancel = async () => { setErr(''); try { await cancelRentalBooking(id); await load(); } catch (e) { setErr(errText(e)); } };

  if (!id) return <p className="p-6 text-sm">No rental selected.</p>;
  const base = b ? (b.totalDue ?? b.rentalPrice + b.depositAmount) : 0;
  const fee = b?.status === 'ACCEPTED' ? (method === 'momo' ? (quote?.fee ?? 0) : 0) : (b?.payFee ?? 0);
  const total = b?.status === 'ACCEPTED' ? (method === 'wallet' ? (wallet?.total ?? base) : (quote?.total ?? base)) : base + fee;

  return (
    <main className="min-h-screen bg-[#fbf9f3] px-4 pb-32 pt-12">
      <div className="flex items-center gap-3">
        <button onClick={() => router.push('/rentals/mine')} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e3e8e2] bg-white"><ArrowLeft size={18} /></button>
        <h1 className="text-xl font-extrabold text-[#17342b]">{b?.status === 'ACCEPTED' ? 'Request accepted' : 'Your request'}</h1>
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
      {!b && !err && <p className="mt-6 text-sm text-gray-500">Loading…</p>}
      {b && (
        <>
          {b.status === 'REQUESTED' && (
            <div className="mt-4 rounded-2xl bg-[#17342b] p-4 text-white">
              <div className="text-[10px] font-extrabold tracking-[2px] text-[#9fd8c0]">WAITING FOR THE OWNER</div>
              <div className="mt-1 text-3xl font-extrabold">{timeLeft(b.answerBy)} left</div>
              <p className="mt-1 text-xs text-[#d4eadf]">{b.shop?.name} has up to 2 hours to answer. You pay nothing until they accept.</p>
            </div>
          )}
          {b.status === 'ACCEPTED' && (
            <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center">
              <div className="text-4xl">✅</div>
              <div className="mt-1 text-xl font-extrabold text-[#17342b]">{b.shop?.name} said yes</div>
              <p className="mt-1 text-xs text-[#145c44]">Pay within {b.payBy ? timeLeft(b.payBy) : '1 hour'} to lock in the {carName(b.car)}.</p>
            </div>
          )}
          {b.status === 'DEPOSIT_PAID' && (
            <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center"><div className="text-4xl">🔑</div><div className="mt-1 text-xl font-extrabold text-[#17342b]">You are booked</div><p className="mt-1 text-xs text-[#145c44]">Paid in full. See you at pick-up.</p></div>
          )}
          {b.status === 'ACTIVE' && <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center"><div className="text-4xl">🚗</div><div className="mt-1 text-xl font-extrabold text-[#17342b]">Enjoy the road</div><p className="mt-1 text-xs text-[#145c44]">Return the car on time and in the same condition to get your deposit back.</p></div>}
          {b.status === 'COMPLETED' && <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center"><div className="text-4xl">🎉</div><div className="mt-1 text-xl font-extrabold text-[#17342b]">Rental finished</div><p className="mt-1 text-xs text-[#145c44]">{b.depositRefunded > 0 ? `${rwf(b.depositRefunded)} of your deposit was sent back to your mobile money number${b.payPhoneHint ? ` ending ${b.payPhoneHint}` : ''}.` : 'Your deposit was used for this rental.'}{b.depositToShop > 0 ? ` ${rwf(b.depositToShop)} went to the shop.` : ''}</p>{b.resolutionNote && <p className="mt-1 text-xs text-[#145c44]">Zana’s note: {b.resolutionNote}</p>}</div>}
          {b.status === 'DISPUTED' && <div className="mt-4 rounded-2xl bg-red-50 p-4 text-center text-red-800"><div className="text-3xl">🔎</div><div className="mt-1 text-lg font-extrabold">The shop reported damage</div><p className="mt-1 text-xs">Zana is reviewing it. Your {rwf(b.depositAmount)} deposit stays on hold until then.</p></div>}
          {['DECLINED', 'EXPIRED', 'CANCELLED'].includes(b.status) && (
            <div className="mt-4 rounded-2xl bg-gray-100 p-4 text-center">
              <div className="text-lg font-extrabold text-[#17342b]">{b.status === 'DECLINED' ? 'The shop could not rent you this car' : b.status === 'EXPIRED' ? 'This request ran out of time' : 'Cancelled'}</div>
              {b.declineReason && <p className="mt-1 text-xs text-gray-600">“{b.declineReason}”</p>}
              {b.depositRefunded > 0 && <p className="mt-1 text-xs text-gray-600">{rwf(b.depositRefunded)} is being sent back to {b.payPhoneHint ? `your mobile money number ending ${b.payPhoneHint}` : "your Zana wallet"}.</p>}
              <Link href="/rentals" className="mt-3 inline-block rounded-full bg-[#00A082] px-5 py-2.5 text-xs font-extrabold text-white">Find another car</Link>
            </div>
          )}

          <div className="mt-3 rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
            <div className="text-base font-extrabold text-[#17342b]">{carName(b.car)}{b.withDriver ? ', with a driver' : ', self-drive'}</div>
            <div className="mt-0.5 text-xs text-gray-500">{b.shop?.name}{b.shop?.address ? ` · ${b.shop.address}` : ''}</div>
            <div className="mt-0.5 text-xs text-gray-500">{fmtStamp(b.startAt)} to {fmtStamp(b.endAt)}</div>
          </div>
          <div className="mt-3 divide-y divide-[#eef1ec] rounded-2xl border border-[#e3e8e2] bg-white px-3.5 text-sm">
            <Row k={`${b.days} day${b.days === 1 ? '' : 's'}`} v={rwf(b.rentalPrice)} bold />
            <Row k={`Security deposit (${b.depositPct}%, refundable)`} v={rwf(b.depositAmount)} />
            {(b.status !== 'ACCEPTED' || quote) && fee > 0 && <Row k="Mobile money fee (not refundable)" v={rwf(fee)} />}
            <Row k={b.status === 'ACCEPTED' ? 'Total you pay now' : 'Total you paid'} v={rwf(total)} bold />
          </div>

          {b.status === 'ACCEPTED' && (
            <div className="mt-4 space-y-2">
              {stage === 'waiting' && (
                <div className="rounded-2xl bg-[#17342b] p-4 text-center text-white">
                  <div className="text-sm font-extrabold">Approve the payment on your phone</div>
                  <p className="mt-1 text-xs text-[#d4eadf]">We sent a request for {rwf(total)} to {phone || 'your mobile money number'}. Enter your PIN to approve it. This page updates by itself.</p>
                  {slow && <p className="mt-2 text-xs text-amber-200">Still waiting. If you approved it, give it a minute. You can leave this page; your booking updates once the payment arrives.</p>}
                </div>
              )}
              {stage === 'otp' && (
                <div className="rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
                  <p className="text-xs text-gray-600">We sent a code by SMS to {phone}. Type it here to continue.</p>
                  <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" placeholder="------" className="mt-3 w-full rounded-xl border border-[#e3e8e2] px-3 py-3 text-center text-xl tracking-[0.4em]" />
                  <button onClick={() => pay(true)} disabled={busy || code.trim().length < 4} className="mt-3 w-full rounded-full bg-[#00A082] py-3.5 text-sm font-extrabold text-white disabled:opacity-40">{busy ? 'Please wait…' : 'Confirm and pay'}</button>
                  <button onClick={() => pay(false)} disabled={busy} className="mt-2 w-full py-2 text-xs font-extrabold text-[#145c44] disabled:opacity-40">Send a new code</button>
                </div>
              )}
              {stage === 'form' && <PayMethodTabs method={method} onChange={setMethod} wallet={wallet} momoUnavailable={noMomo} />}
              {stage === 'form' && method === 'wallet' && <WalletPayCard wallet={wallet} price={b.rentalPrice + b.depositAmount} busy={busy} onPay={payWallet} />}
              {stage === 'form' && method === 'momo' && (
                <div className="rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
                  <label className="text-[11px] font-extrabold tracking-[1.5px] text-gray-500">PAY WITH MOBILE MONEY</label>
                  {saved.length > 1 && <div className="mt-2 flex flex-wrap gap-2">{saved.map(n => <button key={n.id} type="button" onClick={() => setPhone(n.phone)} className={`rounded-full border px-3 py-1 text-xs font-bold ${phone === n.phone ? 'border-[#00A082] bg-[#e4f2ec] text-[#145c44]' : 'border-[#e3e8e2] text-gray-600'}`}>{n.phone}</button>)}</div>}
                  <input value={phone} onChange={e => setPhone(e.target.value.replace(/[^0-9+]/g, ''))} inputMode="tel" placeholder="07XXXXXXXX" className="mt-2 w-full rounded-xl border border-[#e3e8e2] px-3 py-3 text-base font-bold text-[#17342b]" />
                  <p className="mt-2 text-[11px] leading-4 text-gray-500">You pay {rwf(total)} once, here, including the mobile money fee. The {rwf(b.depositAmount)} deposit and any refund are always sent back to this same number, never to your wallet, minus the small mobile money transfer fee (shown on your phone when it is sent).</p>
                  <button onClick={() => pay(false)} disabled={busy || !quote} className="mt-3 w-full rounded-full bg-[#00A082] py-3.5 text-sm font-extrabold text-white disabled:opacity-40">{busy ? 'Please wait…' : quote ? `Pay ${rwf(total)}` : 'Getting your total…'}</button>
                </div>
              )}
              <button onClick={cancel} disabled={stage === 'waiting'} className="w-full py-2 text-sm font-extrabold text-red-600 disabled:opacity-30">Cancel request</button>
            </div>
          )}
          {b.status === 'REQUESTED' && <button onClick={cancel} className="mt-4 w-full rounded-full border border-red-200 bg-white py-3.5 text-sm font-extrabold text-red-600">Cancel request</button>}
          {b.status === 'DEPOSIT_PAID' && (
            <div className="mt-4">
              <button onClick={cancel} className="w-full py-2 text-sm font-extrabold text-red-600">Cancel rental</button>
              <p className="text-center text-[11px] text-gray-500">Free until 24 hours before pick-up, and everything is sent back to your mobile money number. After that the shop keeps one day’s rent and the rest is sent back.</p>
            </div>
          )}

          {['ACCEPTED', 'DEPOSIT_PAID', 'ACTIVE'].includes(b.status) && (
            <div className="mt-4 space-y-2">
              {!b.withDriver && <div className="rounded-2xl border border-[#e3e8e2] bg-white p-3 text-xs leading-5 text-gray-600"><b className="text-[#17342b]">Bring your driving licence and ID.</b> The shop checks them before handing over the keys.</div>}
              <div className="rounded-2xl border border-[#e3e8e2] bg-white p-3 text-xs leading-5 text-gray-600"><b className="text-[#17342b]">Tip: photograph the car first.</b> Before you drive, take photos with your own phone: front, back, both sides, inside and the dashboard. They help if there is ever a disagreement.</div>
            </div>
          )}
        </>
      )}
    </main>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return <div className="flex items-center justify-between gap-3 py-2.5"><span className="text-xs text-gray-500">{k}</span><span className={`text-sm ${bold ? 'font-extrabold' : 'font-bold'} text-[#17342b]`}>{v}</span></div>;
}

export default function RentalBookingPage() {
  return <Suspense fallback={<p className="p-6 text-sm">Loading…</p>}><Inner /></Suspense>;
}
