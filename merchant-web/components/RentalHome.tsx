'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import SlideToConfirm from './SlideToConfirm';
import RentalBrand from './RentalBrand';
import { acceptRental, carName, errText, fmtShortRange, rentalSummary, rwf, timeLeft, RentalSummary } from '../lib/api/rentals';

/** What a car rental shop sees instead of the food dashboard. */
export default function RentalHome() {
  const [d, setD] = useState<RentalSummary | null>(null);
  const [err, setErr] = useState('');
  const [, tick] = useState(0);

  const load = () => rentalSummary().then(setD).catch(e => setErr(errText(e, 'Could not load your shop.')));
  useEffect(() => { load(); const t = setInterval(() => { tick(n => n + 1); }, 30000); const r = setInterval(load, 60000); return () => { clearInterval(t); clearInterval(r); }; }, []);

  const accept = async (id: string) => {
    try { await acceptRental(id); await load(); return true; }
    catch (e) { setErr(errText(e)); return false; }
  };

  const today = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const approved = d?.shop.status === 'APPROVED';

  return (
    <div className="pb-28 bg-[#fbf9f3] min-h-screen">
      <div className="relative h-[184px] overflow-hidden rounded-b-[26px] bg-[#17342b]">
        <div className="absolute inset-0 bg-cover bg-left-bottom" style={{ backgroundImage: 'url(/kigali-skyline.webp)' }} />
        <div className="absolute left-0 right-0 bottom-0 h-8 bg-[#26272b]" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/rental-car.webp" alt="" className="absolute right-2 bottom-1 w-[150px] h-auto" />
        <div className="absolute left-5 top-4"><RentalBrand light /></div>
        <div className="absolute left-5 top-14 text-white" style={{ textShadow: '0 1px 8px rgba(0,0,0,.5)' }}>
          <div className="text-[11px] font-bold tracking-[2px] text-[#9fd8c0]">CAR RENTAL</div>
          <div className="text-2xl font-extrabold leading-7 mt-0.5">{d?.shop.name ?? 'Your shop'}</div>
          <div className="text-xs text-[#e4f2ec] mt-0.5">{today}{d ? (approved ? ' · Verified by Zana' : '') : ''}</div>
        </div>
      </div>

      <div className="px-4 mt-3">
        {err && <p className="mb-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
        {d && !approved && (
          <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">Zana is still verifying your shop. You can add cars now; they go live once your shop and the cars are approved.</p>
        )}

        <div className="grid grid-cols-3 gap-2">
          <Stat n={d?.carsOut ?? 0} label="Cars out now" />
          <Stat n={d?.pickupsToday ?? 0} label="Pick-ups today" />
          <Stat n={d?.newRequests ?? 0} label="New requests" dark />
        </div>

        <div className="mt-5 flex items-center justify-between">
          <h2 className="text-[15px] font-extrabold text-[#17342b]">Requests to answer</h2>
          <Link href="/bookings" className="text-xs font-extrabold text-zana-primary">See all</Link>
        </div>

        {d && d.requests.length === 0 && (
          <div className="mt-2 rounded-2xl border border-[#e3e8e2] bg-white px-4 py-5 text-center text-sm text-zana-muted">
            {d.cars === 0 ? <>No cars yet. <Link href="/fleet/add" className="font-bold text-zana-primary">Add your first car</Link> to get requests.</> : 'No requests right now.'}
          </div>
        )}

        {d?.requests.map((b, i) => (
          <div key={b.id} className="mt-2.5 rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
            <Link href={`/booking?id=${b.id}`} className="block">
              <div className="flex items-center justify-between">
                <div className="text-sm font-extrabold text-[#17342b]">{b.customer?.name ?? 'Customer'}</div>
                <div className="text-xs font-extrabold text-[#145c44]">{rwf(b.rentalPrice)}</div>
              </div>
              <div className="mt-0.5 text-xs text-zana-muted">{carName(b.car)} · {fmtShortRange(b.startAt, b.endAt)}</div>
              <div className="mt-2 flex items-center gap-2">
                {b.withDriver && <span className="rounded-full bg-[#fff3d6] px-2 py-0.5 text-[10px] font-extrabold text-[#8a5a00]">Arrange a driver</span>}
                <span className="ml-auto text-xs font-extrabold text-zana-primary">Answer in {timeLeft(b.answerBy)}</span>
              </div>
            </Link>
            {i === 0 && (
              <div className="mt-2.5">
                <SlideToConfirm label="Slide to accept" successLabel="Accepted" onComplete={() => accept(b.id)} />
              </div>
            )}
          </div>
        ))}

        <div className="mt-4 flex items-center gap-3 rounded-2xl border border-[#c7e3d6] bg-[#e4f2ec] px-4 py-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-xl">💰</div>
          <div>
            <div className="text-xs font-bold text-[#145c44]">Earned this month</div>
            <div className="text-[19px] font-extrabold text-[#17342b]">{rwf(d?.earnedThisMonth ?? 0)}</div>
          </div>
        </div>
        {d && <p className="mt-3 text-[11px] leading-4 text-zana-muted">Customers pay the full amount to Zana in the app. When you confirm the car was handed over, your rental income is added to your Zana wallet and you can withdraw it. Zana holds the customer’s {d.rules.depositPct}% security deposit and refunds it when the car comes back fine.</p>}
      </div>
    </div>
  );
}

function Stat({ n, label, dark }: { n: number; label: string; dark?: boolean }) {
  return (
    <div className={`rounded-2xl border px-2.5 py-3 ${dark ? 'border-[#17342b] bg-[#17342b] text-white' : 'border-[#e3e8e2] bg-white text-[#17342b]'}`}>
      <div className="text-[22px] font-extrabold leading-none">{n}</div>
      <div className={`mt-1 text-[10px] font-bold ${dark ? 'text-[#9fd8c0]' : 'text-zana-muted'}`}>{label}</div>
    </div>
  );
}
