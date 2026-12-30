'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import RentalBrand from '../../components/RentalBrand';
import { RentalCalendar, RentalCar, blockRentalDates, carName, errText, fmtDay, rentalCalendar, rentalCars, unblockRentalDates } from '../../lib/api/rentals';

const pad = (n: number) => String(n).padStart(2, '0');
const key = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayStart = (k: string) => new Date(`${k}T00:00:00`);

export default function CalendarPage() {
  const [cars, setCars] = useState<RentalCar[] | null>(null);
  const [carId, setCarId] = useState('');
  const [month, setMonth] = useState(() => { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth() + 1)}`; });
  const [cal, setCal] = useState<RentalCalendar | null>(null);
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [note, setNote] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);

  useEffect(() => { rentalCars().then(c => { setCars(c); if (c[0]) setCarId(c[0].id); }).catch(e => setErr(errText(e))); }, []);
  const load = useCallback(() => { if (carId) rentalCalendar(carId, month).then(setCal).catch(e => setErr(errText(e))); }, [carId, month]);
  useEffect(() => { load(); }, [load]);

  // Which days are covered, and by what.
  const marks = useMemo(() => {
    const m = new Map<string, 'booked' | 'requested' | 'blocked'>();
    const paint = (a: string, b: string, kind: 'booked' | 'requested' | 'blocked') => {
      const s = new Date(a), e = new Date(b);
      for (let d = new Date(s.getFullYear(), s.getMonth(), s.getDate()); d < e; d.setDate(d.getDate() + 1)) {
        const k = key(d); if (!(m.get(k) === 'booked')) m.set(k, kind);
      }
    };
    cal?.blocks.forEach(b => paint(b.startAt, b.endAt, 'blocked'));
    cal?.bookings.forEach(b => paint(b.startAt, b.endAt, b.status === 'REQUESTED' ? 'requested' : 'booked'));
    return m;
  }, [cal]);

  const [y, mo] = month.split('-').map(Number);
  const first = new Date(y, mo - 1, 1);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const days = new Date(y, mo, 0).getDate();
  const move = (n: number) => { const d = new Date(y, mo - 1 + n, 1); setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };
  const title = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const block = async () => {
    setErr('');
    if (!from || !to) return setErr('Pick the first and last day to block.');
    if (to < from) return setErr('The last day must not be before the first day.');
    setBusy(true);
    try {
      const end = dayStart(to); end.setDate(end.getDate() + 1);
      await blockRentalDates(carId, dayStart(from).toISOString(), end.toISOString(), note.trim() || undefined);
      setFrom(''); setTo(''); setNote(''); load();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-[#fbf9f3] px-4 pt-6 pb-28">
      <div className="mb-4"><RentalBrand /></div>
      <h1 className="text-2xl font-extrabold text-[#17342b]">Calendar</h1>
      <p className="text-xs text-zana-muted">{cars?.find(c => c.id === carId) ? carName(cars.find(c => c.id === carId)) : 'Pick a car'}</p>
      {cars && cars.length === 0 && <p className="mt-6 rounded-2xl border border-[#e3e8e2] bg-white p-5 text-center text-sm text-zana-muted">Add a car first, then you can see and block its dates here.</p>}
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {cars?.map(c => <button key={c.id} onClick={() => setCarId(c.id)} className={`shrink-0 rounded-full px-4 py-2 text-xs font-extrabold ${carId === c.id ? 'bg-zana-primary text-white' : 'border border-[#e3e8e2] bg-white text-[#17342b]'}`}>{c.model}</button>)}
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}

      {carId && (
        <>
          <div className="mt-4 flex items-center justify-between">
            <button onClick={() => move(-1)} aria-label="Previous month" className="h-9 w-9 rounded-full border border-[#e3e8e2] bg-white font-bold">‹</button>
            <h2 className="text-base font-extrabold text-[#17342b]">{title}</h2>
            <button onClick={() => move(1)} aria-label="Next month" className="h-9 w-9 rounded-full border border-[#e3e8e2] bg-white font-bold">›</button>
          </div>
          <div className="mt-3 grid grid-cols-7 gap-1.5 text-center">
            {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => <div key={d} className="text-[10px] font-extrabold text-zana-muted">{d}</div>)}
            {Array.from({ length: lead }).map((_, i) => <div key={`e${i}`} />)}
            {Array.from({ length: days }).map((_, i) => {
              const k = `${month}-${pad(i + 1)}`; const m = marks.get(k);
              const cls = m === 'booked' ? 'bg-zana-primary text-white' : m === 'requested' ? 'bg-[#fff3d6] text-[#8a5a00]' : m === 'blocked' ? 'bg-gray-200 text-gray-500' : 'border border-[#e3e8e2] bg-white text-[#17342b]';
              return <div key={k} className={`flex h-10 items-center justify-center rounded-xl text-sm font-bold ${cls}`}>{i + 1}</div>;
            })}
          </div>
          <div className="mt-3 flex gap-4 text-[11px] font-bold text-zana-muted">
            <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-zana-primary" />Booked</span>
            <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#e6b43c]" />Requested</span>
            <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-gray-300" />Blocked by you</span>
          </div>

          <div className="mt-5 rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
            <h3 className="text-sm font-extrabold text-[#17342b]">Block days for this car</h3>
            <p className="text-[11px] text-zana-muted">Use this when the car is not free (family use, service, a private deal).</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="text-[10px] font-extrabold tracking-wide text-zana-muted">FIRST DAY<input type="date" value={from} onChange={e => setFrom(e.target.value)} className="mt-1 w-full rounded-xl border border-[#e3e8e2] px-2 py-2 text-sm font-bold text-[#17342b]" /></label>
              <label className="text-[10px] font-extrabold tracking-wide text-zana-muted">LAST DAY<input type="date" value={to} onChange={e => setTo(e.target.value)} className="mt-1 w-full rounded-xl border border-[#e3e8e2] px-2 py-2 text-sm font-bold text-[#17342b]" /></label>
            </div>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional)" className="mt-2 w-full rounded-xl border border-[#e3e8e2] px-3 py-2 text-sm" />
            <button onClick={block} disabled={busy} className="mt-2 h-11 w-full rounded-full bg-[#17342b] text-sm font-extrabold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Block these days'}</button>
            {cal && cal.blocks.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {cal.blocks.map(b => (
                  <li key={b.id} className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2 text-xs">
                    <span className="font-bold text-[#17342b]">{fmtDay(b.startAt)} to {fmtDay(new Date(new Date(b.endAt).getTime() - 1).toISOString())}{b.note ? ` · ${b.note}` : ''}</span>
                    <button onClick={() => unblockRentalDates(carId, b.id).then(load).catch(e => setErr(errText(e)))} className="font-extrabold text-red-600">Remove</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
