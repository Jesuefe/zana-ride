'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { BODY_TYPES, RentalCar, browseRentalCars, carName, defaultRange, errText, fmtStamp, rwf } from '../../lib/api/rentals';

export default function RentalsPage() {
  const router = useRouter();
  const [range, setRange] = useState(defaultRange);
  const [body, setBody] = useState('');
  const [cars, setCars] = useState<RentalCar[] | null>(null);
  const [err, setErr] = useState('');

  const iso = (v: string) => new Date(v).toISOString();
  const valid = new Date(range.end) > new Date(range.start) && new Date(range.start).getTime() > Date.now() - 300000;

  const load = useCallback(() => {
    if (!valid) { setCars([]); setErr('Pick-up must be in the future, and the return after it.'); return; }
    setErr(''); setCars(null);
    browseRentalCars({ from: iso(range.start), to: iso(range.end), bodyType: body || undefined })
      .then(setCars).catch(e => { setCars([]); setErr(errText(e, 'Could not load cars.')); });
  }, [range, body, valid]);
  useEffect(() => { load(); }, [load]);

  const q = `from=${encodeURIComponent(valid ? iso(range.start) : '')}&to=${encodeURIComponent(valid ? iso(range.end) : '')}`;

  return (
    <main className="min-h-screen bg-[#fbf9f3] px-4 pb-24 pt-12">
      <div className="flex items-center gap-3">
        <button onClick={() => router.push('/')} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e3e8e2] bg-white"><ArrowLeft size={18} /></button>
        <h1 className="flex-1 text-xl font-extrabold text-[#17342b]">Rentals</h1>
        <Link href="/rentals/mine" className="text-xs font-extrabold text-[#00A082]">My rentals</Link>
      </div>

      <div className="mt-4 rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="text-[10px] font-extrabold tracking-[1.5px] text-gray-500">PICK-UP</span>
            <input type="datetime-local" value={range.start} onChange={e => setRange(r => ({ ...r, start: e.target.value }))} className="mt-1 w-full rounded-xl border border-[#e3e8e2] px-2 py-2 text-[13px] font-bold text-[#17342b]" /></label>
          <label className="block"><span className="text-[10px] font-extrabold tracking-[1.5px] text-gray-500">RETURN</span>
            <input type="datetime-local" value={range.end} onChange={e => setRange(r => ({ ...r, end: e.target.value }))} className="mt-1 w-full rounded-xl border border-[#e3e8e2] px-2 py-2 text-[13px] font-bold text-[#17342b]" /></label>
        </div>
        {valid && <p className="mt-2 text-right text-xs font-extrabold text-[#00A082]">{Math.max(1, Math.ceil((new Date(range.end).getTime() - new Date(range.start).getTime()) / 86400000))} days · Kigali</p>}
      </div>

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {BODY_TYPES.map(b => <button key={b.id} onClick={() => setBody(b.id)} className={`shrink-0 rounded-full px-4 py-2 text-xs font-extrabold ${body === b.id ? 'bg-[#00A082] text-white' : 'border border-[#e3e8e2] bg-white text-[#17342b]'}`}>{b.label}</button>)}
      </div>

      {err && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{err}</p>}
      <p className="mt-3 text-xs font-bold text-gray-500">{cars === null ? 'Looking for cars…' : `${cars.length} car${cars.length === 1 ? '' : 's'} available`}</p>

      {cars && cars.length === 0 && !err && (
        <div className="mt-3 rounded-2xl border border-[#e3e8e2] bg-white p-6 text-center">
          <div className="text-4xl">🚗</div>
          <p className="mt-2 text-sm font-extrabold text-[#17342b]">No cars free for these dates</p>
          <p className="mt-1 text-xs text-gray-500">Try other dates or another car type.</p>
        </div>
      )}

      <div className="mt-3 space-y-3">
        {cars?.map(c => (
          <Link key={c.id} href={`/rentals/car?id=${c.id}&${q}`} className="block rounded-3xl border border-[#e3e8e2] bg-white p-3">
            <div className="flex h-40 items-center justify-center rounded-2xl bg-[#e4f2ec]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.imageUrl ? <img src={c.imageUrl} alt={carName(c)} className="h-36 w-full object-contain" /> : <span className="text-6xl">🚗</span>}
            </div>
            <div className="mt-2.5 flex items-start justify-between gap-2">
              <div>
                <div className="text-base font-extrabold text-[#17342b]">{carName(c)}</div>
                <div className="text-xs text-gray-500">{c.shop?.name}{c.pickupArea ? ` · ${c.pickupArea}` : ''}</div>
              </div>
              <div className="text-right"><div className="text-base font-extrabold text-[#17342b]">{c.pricePerDay.toLocaleString()}</div><div className="text-[10px] text-gray-500">RWF per day</div></div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-bold text-gray-600">
              <span className="rounded-full bg-gray-100 px-2 py-1">{c.seats} seats</span>
              <span className="rounded-full bg-gray-100 px-2 py-1">{c.gearbox === 'AUTO' ? 'Automatic' : 'Manual'}</span>
              <span className="rounded-full bg-gray-100 px-2 py-1">{c.selfDrive ? (c.driverPerDay != null ? 'Self-drive or driver' : 'Self-drive') : 'With driver'}</span>
              {c.quote && <span className="rounded-full bg-[#e4f2ec] px-2 py-1 text-[#145c44]">{rwf(c.quote.rentalPrice)} total</span>}
            </div>
          </Link>
        ))}
      </div>
      {valid && range.start && <p className="mt-4 text-center text-[11px] text-gray-400">{fmtStamp(iso(range.start))} to {fmtStamp(iso(range.end))}</p>}
    </main>
  );
}
