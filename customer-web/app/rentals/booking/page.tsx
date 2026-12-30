'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import SlideToConfirm from '../../../components/SlideToConfirm';
import { RentalBooking, cancelRentalBooking, carName, errText, fmtStamp, myRental, payRentalDeposit, rentalWallet, rwf, timeLeft } from '../../../lib/api/rentals';

function Inner() {
  const router = useRouter();
  const id = useSearchParams().get('id') ?? '';
  const [b, setB] = useState<RentalBooking | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [, tick] = useState(0);

  const load = useCallback(() => myRental(id).then(setB).catch(e => setErr(errText(e, 'Could not load this rental.'))), [id]);
  useEffect(() => { if (!id) return; load(); const p = setInterval(load, 15000); const t = setInterval(() => tick(n => n + 1), 30000); return () => { clearInterval(p); clearInterval(t); }; }, [id, load]);
  useEffect(() => { if (b?.status === 'ACCEPTED') rentalWallet().then(w => setBalance(w.balance)).catch(() => {}); }, [b?.status]);

  const pay = async () => {
    setErr('');
    try { await payRentalDeposit(id); await load(); return true; }
    catch (e) {
      setErr(errText(e));
      rentalWallet().then(w => setBalance(w.balance)).catch(() => {});
      return false;
    }
  };
  const cancel = async () => { setErr(''); try { await cancelRentalBooking(id); await load(); } catch (e) { setErr(errText(e)); } };

  if (!id) return <p className="p-6 text-sm">No rental selected.</p>;
  const short = b && balance !== null && balance < b.depositAmount ? b.depositAmount - balance : 0;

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
              <p className="mt-1 text-xs text-[#145c44]">Pay the security deposit within {b.payBy ? timeLeft(b.payBy) : '1 hour'} to lock in the {carName(b.car)}.</p>
            </div>
          )}
          {b.status === 'DEPOSIT_PAID' && (
            <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center"><div className="text-4xl">🔑</div><div className="mt-1 text-xl font-extrabold text-[#17342b]">You are booked</div><p className="mt-1 text-xs text-[#145c44]">Deposit paid. See you at pick-up.</p></div>
          )}
          {b.status === 'ACTIVE' && <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center"><div className="text-4xl">🚗</div><div className="mt-1 text-xl font-extrabold text-[#17342b]">Enjoy the road</div><p className="mt-1 text-xs text-[#145c44]">Return the car on time and in the same condition to get your deposit back.</p></div>}
          {b.status === 'COMPLETED' && <div className="mt-4 rounded-2xl bg-[#e4f2ec] p-4 text-center"><div className="text-4xl">🎉</div><div className="mt-1 text-xl font-extrabold text-[#17342b]">Rental finished</div><p className="mt-1 text-xs text-[#145c44]">{b.depositRefunded > 0 ? `${rwf(b.depositRefunded)} of your deposit went back to your Zana wallet.` : 'Your deposit was used for this rental.'}{b.depositToShop > 0 ? ` ${rwf(b.depositToShop)} went to the shop.` : ''}</p>{b.resolutionNote && <p className="mt-1 text-xs text-[#145c44]">Zana’s note: {b.resolutionNote}</p>}</div>}
          {b.status === 'DISPUTED' && <div className="mt-4 rounded-2xl bg-red-50 p-4 text-center text-red-800"><div className="text-3xl">🔎</div><div className="mt-1 text-lg font-extrabold">The shop reported damage</div><p className="mt-1 text-xs">Zana is reviewing it. Your {rwf(b.depositAmount)} deposit stays on hold until then.</p></div>}
          {['DECLINED', 'EXPIRED', 'CANCELLED'].includes(b.status) && (
            <div className="mt-4 rounded-2xl bg-gray-100 p-4 text-center">
              <div className="text-lg font-extrabold text-[#17342b]">{b.status === 'DECLINED' ? 'The shop could not rent you this car' : b.status === 'EXPIRED' ? 'This request ran out of time' : 'Cancelled'}</div>
              {b.declineReason && <p className="mt-1 text-xs text-gray-600">“{b.declineReason}”</p>}
              {b.depositRefunded > 0 && <p className="mt-1 text-xs text-gray-600">{rwf(b.depositRefunded)} was returned to your Zana wallet.</p>}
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
            <Row k="Pay the shop at pick-up" v={rwf(b.rentalPrice)} />
            <Row k={`Security deposit (${b.depositPct}%, refundable)`} v={rwf(b.depositAmount)} />
          </div>

          {b.status === 'ACCEPTED' && (
            <div className="mt-4 space-y-2">
              <p className="text-xs text-gray-600">Your Zana wallet: <b className="text-[#17342b]">{balance === null ? '…' : rwf(balance)}</b></p>
              {short > 0 && (
                <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">You need {rwf(short)} more in your wallet. <Link href="/wallet" className="font-extrabold underline">Top up</Link>, then come back here.</div>
              )}
              <SlideToConfirm label={`Slide to pay ${rwf(b.depositAmount)}`} successLabel="Deposit paid" disabled={short > 0} onComplete={pay} />
              <button onClick={cancel} className="w-full py-2 text-sm font-extrabold text-red-600">Cancel request</button>
            </div>
          )}
          {b.status === 'REQUESTED' && <button onClick={cancel} className="mt-4 w-full rounded-full border border-red-200 bg-white py-3.5 text-sm font-extrabold text-red-600">Cancel request</button>}
          {b.status === 'DEPOSIT_PAID' && (
            <div className="mt-4">
              <button onClick={cancel} className="w-full py-2 text-sm font-extrabold text-red-600">Cancel rental</button>
              <p className="text-center text-[11px] text-gray-500">Free until 24 hours before pick-up. After that the shop keeps one day’s rent from your deposit.</p>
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
