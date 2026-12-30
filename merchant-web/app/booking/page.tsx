'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import SlideToConfirm from '../../components/SlideToConfirm';
import {
  RentalBooking, STATUS_LABEL, STATUS_STYLE, acceptRental, cancelRental, carName, declineRental, errText, fmtRange, handoverRental,
  rentalBooking, returnRental, rwf, timeLeft,
} from '../../lib/api/rentals';

function Inner() {
  const router = useRouter();
  const id = useSearchParams().get('id') ?? '';
  const [b, setB] = useState<RentalBooking | null>(null);
  const [err, setErr] = useState('');
  const [fuel, setFuel] = useState('Full'); const [km, setKm] = useState(''); const [damage, setDamage] = useState(false); const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => rentalBooking(id).then(setB).catch(e => setErr(errText(e, 'Could not load this booking.')));
  useEffect(() => { if (id) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  const run = async (fn: () => Promise<unknown>) => {
    setErr('');
    try { await fn(); await load(); return true; } catch (e) { setErr(errText(e)); return false; }
  };

  if (!id) return <p className="p-6 text-sm">No booking selected.</p>;
  return (
    <div className="min-h-screen bg-[#fbf9f3] px-4 pt-12 pb-32">
      <div className="flex items-center gap-3">
        <button onClick={() => router.back()} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e3e8e2] bg-white"><ArrowLeft size={18} /></button>
        <h1 className="text-xl font-extrabold text-[#17342b]">{b ? (b.status === 'ACTIVE' ? `Return: ${carName(b.car)}` : 'Booking') : 'Booking'}</h1>
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
      {!b && !err && <p className="mt-6 text-sm text-zana-muted">Loading…</p>}
      {b && (
        <>
          {b.status === 'REQUESTED' && (
            <div className="mt-4 rounded-2xl bg-[#17342b] px-4 py-3 text-white">
              <div className="text-[10px] font-extrabold tracking-[2px] text-[#9fd8c0]">ANSWER WITHIN</div>
              <div className="text-2xl font-extrabold">{timeLeft(b.answerBy)}</div>
            </div>
          )}
          <div className="mt-3 rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
            <div className="flex items-center justify-between">
              <div className="text-base font-extrabold text-[#17342b]">{carName(b.car)} · {b.car?.plate}</div>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${STATUS_STYLE[b.status]}`}>{STATUS_LABEL[b.status]}</span>
            </div>
            <div className="mt-0.5 text-xs text-zana-muted">{fmtRange(b.startAt, b.endAt)}</div>
          </div>
          <div className="mt-3 divide-y divide-[#eef1ec] rounded-2xl border border-[#e3e8e2] bg-white px-3.5 text-sm">
            <Row k="Customer" v={b.customer?.name ?? '—'} />
            {b.customer?.phone && b.status !== 'REQUESTED' && b.status !== 'DECLINED' && b.status !== 'EXPIRED' && <Row k="Phone" v={b.customer.phone} />}
            <Row k="Drive" v={b.withDriver ? 'With a driver (you provide the driver)' : 'Self-drive'} />
            <Row k={`${b.days} day${b.days === 1 ? '' : 's'}`} v={rwf(b.rentalPrice)} bold />
            <Row k="Paid to you by the customer at pick-up" v={rwf(b.rentalPrice)} />
            <Row k={`Security deposit (${b.depositPct}%, Zana holds)`} v={rwf(b.depositAmount)} />
            <Row k="Zana commission" v={rwf(b.commissionAmount)} />
            {b.customerNote && <Row k="Customer note" v={b.customerNote} />}
          </div>

          {!b.withDriver && ['REQUESTED', 'ACCEPTED', 'DEPOSIT_PAID'].includes(b.status) && (
            <p className="mt-3 rounded-xl bg-white p-3 text-xs leading-5 text-zana-muted border border-[#e3e8e2]">Self-drive: ask for the customer’s valid driving licence and ID at the handover, before you give the keys.</p>
          )}
          {b.withDriver && ['REQUESTED', 'ACCEPTED', 'DEPOSIT_PAID'].includes(b.status) && (
            <p className="mt-3 rounded-xl bg-[#fff3d6] p-3 text-xs leading-5 text-[#8a5a00]">The customer wants a driver. Arrange one yourself. Zana does not assign or pay drivers for rentals.</p>
          )}

          {b.status === 'REQUESTED' && (
            <div className="mt-5 space-y-2">
              <p className="text-[11px] leading-4 text-zana-muted">Accepting blocks these dates for this car. The customer then pays the security deposit. You are paid the rental price by the customer at pick-up.</p>
              <SlideToConfirm label="Slide to accept" successLabel="Accepted" onComplete={() => run(() => acceptRental(b.id))} />
              <button onClick={() => run(() => declineRental(b.id))} className="w-full py-3 text-sm font-extrabold text-red-600">Decline request</button>
            </div>
          )}

          {b.status === 'ACCEPTED' && (
            <div className="mt-5">
              <p className="text-sm text-zana-muted">Waiting for the customer to pay the deposit{b.payBy ? ` (${timeLeft(b.payBy)} left)` : ''}. The dates are held for them.</p>
              <button onClick={() => run(() => cancelRental(b.id))} className="mt-3 w-full py-3 text-sm font-extrabold text-red-600">Cancel this booking</button>
            </div>
          )}

          {b.status === 'DEPOSIT_PAID' && (
            <div className="mt-5 space-y-2">
              <p className="text-sm text-[#145c44] font-bold">Deposit paid. Hand over the car at pick-up time.</p>
              <SlideToConfirm label="Slide: car handed over" successLabel="Car handed over" onComplete={() => run(() => handoverRental(b.id))} />
              <button onClick={() => run(() => cancelRental(b.id))} className="w-full py-3 text-sm font-extrabold text-red-600">Cancel (customer gets the whole deposit back)</button>
            </div>
          )}

          {b.status === 'ACTIVE' && (
            <div className="mt-5 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="block rounded-2xl border border-[#e3e8e2] bg-white px-3 py-2"><span className="block text-[10px] font-extrabold tracking-[1.5px] text-zana-muted">FUEL LEVEL</span>
                  <select value={fuel} onChange={e => setFuel(e.target.value)} className="mt-0.5 w-full bg-transparent text-sm font-bold text-[#17342b] outline-none">{['Full', '3/4', 'Half', '1/4', 'Empty'].map(f => <option key={f}>{f}</option>)}</select></label>
                <label className="block rounded-2xl border border-[#e3e8e2] bg-white px-3 py-2"><span className="block text-[10px] font-extrabold tracking-[1.5px] text-zana-muted">KILOMETRES</span>
                  <input value={km} onChange={e => setKm(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="48740" className="mt-0.5 w-full bg-transparent text-sm font-bold text-[#17342b] outline-none" /></label>
              </div>
              <label className="flex items-center gap-2 text-sm font-bold text-[#17342b]"><input type="checkbox" checked={damage} onChange={e => setDamage(e.target.checked)} className="h-4 w-4" /> The car has damage</label>
              {damage && <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} placeholder="What is damaged? Zana will review it and decide how the deposit is split." className="w-full rounded-2xl border border-[#e3e8e2] bg-white p-3 text-sm" />}
              <p className="text-[11px] leading-4 text-zana-muted">{damage ? 'Reporting damage keeps the customer’s deposit on hold until Zana has reviewed it.' : 'If the car is the same, confirm and the customer’s security deposit is refunded in full.'}</p>
              {damage ? (
                <button disabled={busy || note.trim().length < 5}
                  onClick={async () => { setBusy(true); await run(() => returnRental(b.id, { fuelLevel: fuel, km: km ? Number(km) : undefined, damageNote: note })); setBusy(false); }}
                  className="h-14 w-full rounded-full border-2 border-red-300 bg-white text-sm font-extrabold text-red-600 disabled:opacity-50">Report damage to Zana</button>
              ) : (
                <SlideToConfirm label="Slide to refund deposit" successLabel="Deposit refunded" onComplete={() => run(() => returnRental(b.id, { fuelLevel: fuel, km: km ? Number(km) : undefined }))} />
              )}
            </div>
          )}

          {b.status === 'DISPUTED' && (
            <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
              <div className="font-extrabold">Zana is reviewing the damage you reported.</div>
              <p className="mt-1 text-xs">“{b.damageNote}”</p>
              <p className="mt-2 text-xs">You will be told how the {rwf(b.depositAmount)} deposit is split.</p>
            </div>
          )}
          {b.status === 'COMPLETED' && (
            <div className="mt-5 rounded-2xl border border-[#c7e3d6] bg-[#e4f2ec] p-3.5 text-sm text-[#145c44]">
              <div className="font-extrabold">Rental finished.</div>
              <p className="mt-1 text-xs">Deposit back to the customer: {rwf(b.depositRefunded)}{b.depositToShop ? ` · paid to you: ${rwf(b.depositToShop)}` : ''}. Zana commission taken from your wallet: {rwf(b.commissionCollected)}{b.commissionCollected < b.commissionAmount ? ` (of ${rwf(b.commissionAmount)}; the rest is still due)` : ''}.</p>
              {b.resolutionNote && <p className="mt-1 text-xs">Zana’s note: {b.resolutionNote}</p>}
            </div>
          )}
          {['DECLINED', 'EXPIRED', 'CANCELLED'].includes(b.status) && <Link href="/bookings" className="mt-5 block text-center text-sm font-extrabold text-zana-primary">Back to bookings</Link>}
        </>
      )}
    </div>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return <div className="flex items-start justify-between gap-3 py-2.5"><span className="text-xs text-zana-muted">{k}</span><span className={`text-right text-sm ${bold ? 'font-extrabold' : 'font-bold'} text-[#17342b]`}>{v}</span></div>;
}

export default function BookingPage() {
  return <Suspense fallback={<p className="p-6 text-sm">Loading…</p>}><Inner /></Suspense>;
}
