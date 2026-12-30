'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { RentalCar, carName, errText, fmtStamp, rentalCarDetail, requestRental, rwf } from '../../../lib/api/rentals';

function Inner() {
  const router = useRouter();
  const sp = useSearchParams();
  const id = sp.get('id') ?? ''; const from = sp.get('from') ?? ''; const to = sp.get('to') ?? '';
  const [car, setCar] = useState<RentalCar | null>(null);
  const [driver, setDriver] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');

  useEffect(() => { if (id) rentalCarDetail(id, from || undefined, to || undefined).then(c => { setCar(c); if (!c.selfDrive) setDriver(true); }).catch(e => setErr(errText(e, 'Could not load this car.'))); }, [id, from, to]);

  const q = car ? (driver ? car.quoteWithDriver : car.quote) : null;
  const hasDates = !!(from && to);

  const send = async () => {
    if (!car || !hasDates) return;
    setBusy(true); setErr('');
    try { const b = await requestRental({ carId: car.id, startAt: from, endAt: to, withDriver: driver, note: note.trim() || undefined }); router.replace(`/rentals/booking?id=${b.id}`); }
    catch (e) { setErr(errText(e)); setBusy(false); }
  };

  return (
    <main className="min-h-screen bg-[#fbf9f3] px-4 pb-40 pt-12">
      <div className="flex items-center gap-3">
        <button onClick={() => router.back()} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e3e8e2] bg-white"><ArrowLeft size={18} /></button>
        <h1 className="text-xl font-extrabold text-[#17342b]">{car ? carName(car) : 'Car'}</h1>
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
      {car && (
        <>
          <div className="mt-4 flex h-52 items-center justify-center rounded-3xl bg-[#e4f2ec]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {car.imageUrl ? <img src={car.imageUrl} alt={carName(car)} className="h-48 w-full object-contain" /> : <span className="text-7xl">🚗</span>}
          </div>
          {car.photoUrls.length > 0 && (
            <div className="mt-2 flex gap-2 overflow-x-auto">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {car.photoUrls.map(u => <img key={u} src={u} alt="" className="h-20 w-28 shrink-0 rounded-xl object-cover" />)}
            </div>
          )}
          <p className="mt-3 text-xs text-gray-500">{car.shop?.name} · {car.color}{car.pickupArea ? ` · ${car.pickupArea} pick-up` : ''}</p>
          <div className="mt-3 grid grid-cols-4 gap-2 text-center">
            {[[String(car.seats), 'Seats'], [car.gearbox === 'AUTO' ? 'Auto' : 'Manual', 'Gearbox'], [car.fuel[0] + car.fuel.slice(1).toLowerCase(), 'Fuel'], [car.bodyType[0].toUpperCase() + car.bodyType.slice(1), 'Type']].map(([a, b]) => (
              <div key={b} className="rounded-2xl border border-[#e3e8e2] bg-white py-2.5"><div className="text-sm font-extrabold text-[#17342b]">{a}</div><div className="text-[10px] text-gray-500">{b}</div></div>
            ))}
          </div>

          <h2 className="mt-5 text-[11px] font-extrabold tracking-[1.5px] text-gray-500">HOW DO YOU WANT TO DRIVE?</h2>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button disabled={!car.selfDrive} onClick={() => setDriver(false)} className={`rounded-2xl border-2 p-3 text-left ${!driver ? 'border-[#00A082] bg-[#e4f2ec]' : 'border-[#e3e8e2] bg-white'} disabled:opacity-40`}>
              <div className="text-sm font-extrabold text-[#17342b]">Self-drive</div>
              <div className="text-[11px] text-gray-500">{rwf(car.pricePerDay)} / day. A valid driving licence is needed.</div>
            </button>
            <button disabled={car.driverPerDay == null} onClick={() => setDriver(true)} className={`rounded-2xl border-2 p-3 text-left ${driver ? 'border-[#00A082] bg-[#e4f2ec]' : 'border-[#e3e8e2] bg-white'} disabled:opacity-40`}>
              <div className="text-sm font-extrabold text-[#17342b]">With a driver</div>
              <div className="text-[11px] text-gray-500">{car.driverPerDay != null ? `+${car.driverPerDay.toLocaleString()} / day. The shop provides the driver.` : 'Not offered for this car.'}</div>
            </button>
          </div>

          <h2 className="mt-5 text-[11px] font-extrabold tracking-[1.5px] text-gray-500">GOOD TO KNOW</h2>
          <div className="mt-2 space-y-2 rounded-2xl border border-[#e3e8e2] bg-white p-3.5 text-xs leading-5 text-gray-600">
            <p>You pay in the app by mobile money after the shop says yes: the rental price plus a refundable security deposit of {car.depositPct ?? 30}%, and the small mobile money fee. The deposit goes back to the same mobile money number when the car is returned in the same condition, minus the transfer fee.</p>
            {!driver && <p>Self-drive: bring your valid driving licence and ID to the pick-up. The shop checks them before handing over the keys.</p>}
            <p><b className="text-[#17342b]">Tip:</b> before you drive off, take photos of the car with your own phone (front, back, both sides, inside and the dashboard). They help if there is ever a disagreement.</p>
          </div>

          {!hasDates && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">Go back and pick your dates first.</p>}
          {hasDates && (
            <div className="mt-4">
              <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={300} placeholder="Note for the shop (optional)" className="w-full rounded-2xl border border-[#e3e8e2] bg-white p-3 text-sm" />
            </div>
          )}
        </>
      )}

      {car && hasDates && q && (
        <div className="fixed bottom-0 left-1/2 w-full max-w-[480px] -translate-x-1/2 border-t border-[#e3e8e2] bg-white px-4 pb-6 pt-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xl font-extrabold text-[#17342b]">{rwf(q.rentalPrice)}</div>
              <div className="text-[11px] text-gray-500">{q.days} day{q.days === 1 ? '' : 's'} · {fmtStamp(from)} to {fmtStamp(to)}</div>
              <div className="text-[11px] font-bold text-[#145c44]">+ {rwf(q.depositAmount)} refundable deposit = {rwf(q.rentalPrice + q.depositAmount)} + mobile money fee</div>
            </div>
            <button onClick={send} disabled={busy} className="rounded-full bg-[#00A082] px-6 py-3.5 text-sm font-extrabold text-white disabled:opacity-60">{busy ? 'Sending…' : 'Request this car'}</button>
          </div>
        </div>
      )}
    </main>
  );
}

export default function CarPage() {
  return <Suspense fallback={<p className="p-6 text-sm">Loading…</p>}><Inner /></Suspense>;
}
