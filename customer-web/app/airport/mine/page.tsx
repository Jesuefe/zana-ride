'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { AirportBooking, errText, fmtStamp, myAirportRides, rwf } from '../../../lib/api/airport';
import { AIRPORT_LABEL } from '../../../components/ActiveBookings';

export default function MyAirportRidesPage() {
  const router = useRouter();
  const [rows, setRows] = useState<AirportBooking[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { myAirportRides().then(setRows).catch(e => setErr(errText(e, 'Could not load your airport rides.'))); }, []);
  return (
    <main className="min-h-screen bg-[#fbf9f3] px-4 pb-40 pt-12 text-[#17342b]">
      <div className="flex items-center gap-3">
        <button onClick={() => router.push('/')} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full border border-[#e3e8e2] bg-white"><ArrowLeft size={18} /></button>
        <h1 className="text-xl font-extrabold">My airport rides</h1>
      </div>
      {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
      {rows && rows.length === 0 && <p className="mt-6 rounded-2xl border border-[#e3e8e2] bg-white p-5 text-center text-sm text-gray-500">No airport rides yet. <Link href="/airport" className="font-extrabold text-[#00A082]">Book one</Link></p>}
      <div className="mt-4 space-y-2.5">
        {rows?.map(b => (
          <Link key={b.id} href={`/airport/booking?id=${b.id}`} className="block rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
            <div className="flex items-center justify-between gap-2"><b className="text-sm">{b.direction === 'TO_AIRPORT' ? 'To the airport' : 'From the airport'}</b><span className={'text-xs font-extrabold ' + (b.status === 'ACCEPTED' ? 'text-amber-700' : ['CANCELLED', 'NO_DRIVER', 'EXPIRED'].includes(b.status) ? 'text-gray-500' : 'text-[#145c44]')}>{AIRPORT_LABEL[b.status]}</span></div>
            <p className="mt-0.5 text-xs text-gray-500">{fmtStamp(b.startAt)}{b.driver ? ` · ${b.driver.name}` : ''} · {rwf(b.price)}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
