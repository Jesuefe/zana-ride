'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Car, Plane } from 'lucide-react';
import { AirportBooking, fmtStamp, myAirportRides } from '../lib/api/airport';
import { RentalBooking, carName, myRentals } from '../lib/api/rentals';

export const AIRPORT_LABEL: Record<string, string> = {
  REQUESTED: 'Waiting for your driver', ACCEPTED: 'Driver accepted. Pay now', PAID: 'Booked', COMPLETED: 'Finished',
  NO_DRIVER: 'No driver found', EXPIRED: 'Payment time ran out', CANCELLED: 'Cancelled',
};
const RENTAL_LABEL: Record<string, string> = { REQUESTED: 'Waiting for the owner', ACCEPTED: 'Owner accepted. Pay now', DEPOSIT_PAID: 'Booked', ACTIVE: 'Car is with you' };

/** The rider's live airport rides and rentals, so a booking is always one tap away after leaving the app. */
export default function ActiveBookings({ airport = true, rentals = false }: { airport?: boolean; rentals?: boolean }) {
  const [a, setA] = useState<AirportBooking[]>([]);
  const [r, setR] = useState<RentalBooking[]>([]);
  useEffect(() => {
    let off = false;
    const load = () => {
      if (airport) myAirportRides().then(x => { if (!off) setA(x.filter(b => ['REQUESTED', 'ACCEPTED', 'PAID'].includes(b.status) && new Date(b.startAt).getTime() > Date.now() - 4 * 3_600_000).reverse()); }).catch(() => {});
      if (rentals) myRentals().then(x => { if (!off) setR(x.filter(b => ['REQUESTED', 'ACCEPTED', 'DEPOSIT_PAID', 'ACTIVE'].includes(b.status))); }).catch(() => {});
    };
    load();
    const t = setInterval(load, 30000);
    return () => { off = true; clearInterval(t); };
  }, [airport, rentals]);
  if (!a.length && !r.length) return null;
  const card = 'flex items-center gap-3 rounded-2xl border border-[#c7e3d6] bg-white p-3';
  return (
    <div className="mb-3 space-y-2">
      {a.map(b => (
        <Link key={b.id} href={`/airport/booking?id=${b.id}`} className={card}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#17342b] text-white"><Plane size={18} /></span>
          <span className="min-w-0 flex-1"><b className="block truncate text-sm text-[#17342b]">{b.direction === 'TO_AIRPORT' ? 'To the airport' : 'From the airport'} · {fmtStamp(b.startAt)}</b><span className={'block text-xs font-bold ' + (b.status === 'ACCEPTED' ? 'text-amber-700' : 'text-[#145c44]')}>{AIRPORT_LABEL[b.status]}</span></span>
          <span className="text-xs font-extrabold text-[#00A082]">Manage</span>
        </Link>
      ))}
      {r.map(b => (
        <Link key={b.id} href={`/rentals/booking?id=${b.id}`} className={card}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#17342b] text-white"><Car size={18} /></span>
          <span className="min-w-0 flex-1"><b className="block truncate text-sm text-[#17342b]">{carName(b.car)} · {fmtStamp(b.startAt)}</b><span className={'block text-xs font-bold ' + (b.status === 'ACCEPTED' ? 'text-amber-700' : 'text-[#145c44]')}>{RENTAL_LABEL[b.status]}</span></span>
          <span className="text-xs font-extrabold text-[#00A082]">Manage</span>
        </Link>
      ))}
    </div>
  );
}
