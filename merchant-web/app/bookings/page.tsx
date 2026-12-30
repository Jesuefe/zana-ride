'use client';

import { useEffect, useState } from 'react';
import RentalBrand from '../../components/RentalBrand';
import Link from 'next/link';
import { RentalBooking, STATUS_LABEL, STATUS_STYLE, carName, errText, fmtShortRange, rentalBookings, rwf, timeLeft } from '../../lib/api/rentals';

const TABS = [
  { id: 'now', label: 'To do', match: ['REQUESTED', 'DEPOSIT_PAID', 'ACTIVE', 'DISPUTED'] },
  { id: 'wait', label: 'Waiting', match: ['ACCEPTED'] },
  { id: 'done', label: 'History', match: ['COMPLETED', 'DECLINED', 'EXPIRED', 'CANCELLED'] },
] as const;

export default function BookingsPage() {
  const [rows, setRows] = useState<RentalBooking[] | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('now');
  const [err, setErr] = useState('');
  useEffect(() => { rentalBookings().then(setRows).catch(e => setErr(errText(e, 'Could not load bookings.'))); }, []);
  const t = TABS.find(x => x.id === tab)!;
  const list = (rows ?? []).filter(b => (t.match as readonly string[]).includes(b.status));

  return (
    <div className="min-h-screen bg-[#fbf9f3] px-4 pt-6 pb-28">
      <div className="mb-4"><RentalBrand /></div>
      <h1 className="text-2xl font-extrabold text-[#17342b]">Bookings</h1>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {TABS.map(x => <button key={x.id} onClick={() => setTab(x.id)} className={`rounded-full py-2 text-xs font-extrabold ${tab === x.id ? 'bg-zana-primary text-white' : 'border border-[#e3e8e2] bg-white text-[#17342b]'}`}>{x.label}</button>)}
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
      {rows && list.length === 0 && <p className="mt-6 rounded-2xl border border-[#e3e8e2] bg-white p-5 text-center text-sm text-zana-muted">Nothing here.</p>}
      <div className="mt-3 space-y-2.5">
        {list.map(b => (
          <Link key={b.id} href={`/booking?id=${b.id}`} className="block rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
            <div className="flex items-center justify-between">
              <div className="text-sm font-extrabold text-[#17342b]">{b.customer?.name ?? 'Customer'}</div>
              <div className="text-xs font-extrabold text-[#145c44]">{rwf(b.rentalPrice)}</div>
            </div>
            <div className="mt-0.5 text-xs text-zana-muted">{carName(b.car)} · {fmtShortRange(b.startAt, b.endAt)}</div>
            <div className="mt-2 flex items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${STATUS_STYLE[b.status]}`}>{STATUS_LABEL[b.status]}</span>
              {b.withDriver && <span className="rounded-full bg-[#fff3d6] px-2 py-0.5 text-[10px] font-extrabold text-[#8a5a00]">With driver</span>}
              {b.status === 'REQUESTED' && <span className="ml-auto text-xs font-extrabold text-zana-primary">Answer in {timeLeft(b.answerBy)}</span>}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
