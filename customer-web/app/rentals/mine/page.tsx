'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { RentalBooking, carName, errText, fmtDay, myRentals, rwf } from '../../../lib/api/rentals';

const LABEL: Record<string, string> = {
  REQUESTED: 'Waiting for the owner', ACCEPTED: 'Pay the deposit', DEPOSIT_PAID: 'Booked', ACTIVE: 'Car is with you', COMPLETED: 'Finished',
  DISPUTED: 'Damage review', DECLINED: 'Declined', EXPIRED: 'Expired', CANCELLED: 'Cancelled',
};

export default function MyRentalsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<RentalBooking[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { myRentals().then(setRows).catch(e => setErr(errText(e, 'Could not load your rentals.'))); }, []);
  return (
    <main className="min-h-screen bg-[#fbf9f3] px-4 pb-24 pt-12">
      <div className="flex items-center gap-3">
        <button onClick={() => router.push('/rentals')} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e3e8e2] bg-white"><ArrowLeft size={18} /></button>
        <h1 className="text-xl font-extrabold text-[#17342b]">My rentals</h1>
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
      {rows && rows.length === 0 && <p className="mt-6 rounded-2xl border border-[#e3e8e2] bg-white p-5 text-center text-sm text-gray-500">No rentals yet. <Link href="/rentals" className="font-extrabold text-[#00A082]">Browse cars</Link></p>}
      <div className="mt-4 space-y-2.5">
        {rows?.map(b => (
          <Link key={b.id} href={`/rentals/booking?id=${b.id}`} className="block rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
            <div className="flex items-center justify-between"><div className="text-sm font-extrabold text-[#17342b]">{carName(b.car)}</div><div className="text-xs font-extrabold text-[#145c44]">{rwf(b.rentalPrice)}</div></div>
            <div className="mt-0.5 text-xs text-gray-500">{b.shop?.name} · {fmtDay(b.startAt)} to {fmtDay(b.endAt)}</div>
            <div className="mt-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${b.status === 'ACCEPTED' ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>{LABEL[b.status]}</span></div>
          </Link>
        ))}
      </div>
    </main>
  );
}
