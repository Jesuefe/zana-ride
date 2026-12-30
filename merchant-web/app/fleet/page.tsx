'use client';

import { useEffect, useState } from 'react';
import RentalBrand from '../../components/RentalBrand';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { RentalCar, carName, errText, rentalCars, rwf, updateRentalCar } from '../../lib/api/rentals';

const STATUS = [
  { v: 'ACTIVE', label: 'Available' },
  { v: 'PAUSED', label: 'Paused' },
  { v: 'GARAGE', label: 'In the garage' },
] as const;

export default function FleetPage() {
  const [cars, setCars] = useState<RentalCar[] | null>(null);
  const [err, setErr] = useState('');
  const load = () => rentalCars().then(setCars).catch(e => setErr(errText(e, 'Could not load your cars.')));
  useEffect(() => { load(); }, []);

  const set = async (c: RentalCar, status: RentalCar['status']) => {
    setErr('');
    try { await updateRentalCar(c.id, { status }); await load(); } catch (e) { setErr(errText(e)); }
  };

  return (
    <div className="min-h-screen bg-[#fbf9f3] px-4 pt-6 pb-28">
      <div className="mb-4"><RentalBrand /></div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-[#17342b]">Your fleet</h1>
          <p className="text-xs text-zana-muted">{cars ? `${cars.length} car${cars.length === 1 ? '' : 's'}` : ' '}</p>
        </div>
        <Link href="/fleet/add" className="flex items-center gap-1 rounded-full bg-zana-primary px-4 py-2.5 text-xs font-extrabold text-white"><Plus size={14} /> Add car</Link>
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
      {cars && cars.length === 0 && <p className="mt-6 rounded-2xl border border-[#e3e8e2] bg-white p-5 text-center text-sm text-zana-muted">No cars yet. Tap “Add car” to list your first one.</p>}
      <div className="mt-4 space-y-2.5">
        {cars?.map(c => (
          <div key={c.id} className="rounded-2xl border border-[#e3e8e2] bg-white p-3">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.imageUrl ? <img src={c.imageUrl} alt="" className="h-14 w-20 rounded-xl bg-[#e4f2ec] object-contain" /> : <div className="flex h-14 w-20 items-center justify-center rounded-xl bg-[#e4f2ec] text-2xl">🚗</div>}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-extrabold text-[#17342b]">{carName(c)} <span className="font-semibold text-zana-muted">· {c.plate}</span></div>
                <div className="text-xs text-zana-muted">{rwf(c.pricePerDay)} / day{c.driverPerDay != null ? ` · driver +${c.driverPerDay.toLocaleString()}` : ''}</div>
                <div className="mt-1">
                  {c.approval === 'APPROVED' && <span className="rounded-full bg-[#e4f2ec] px-2 py-0.5 text-[10px] font-extrabold text-[#145c44]">Live</span>}
                  {c.approval === 'PENDING' && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-700">{c.hasPapers ? 'Zana is checking your papers' : 'Add your papers'}</span>}
                  {c.approval === 'REJECTED' && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-extrabold text-red-700">Needs changes{c.rejectReason ? `: ${c.rejectReason}` : ''}</span>}
                </div>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {STATUS.map(s => (
                <button key={s.v} onClick={() => c.status !== s.v && set(c, s.v)}
                  className={`rounded-full py-2 text-[11px] font-extrabold ${c.status === s.v ? 'bg-zana-primary text-white' : 'bg-gray-100 text-gray-600'}`}>{s.label}</button>
              ))}
            </div>
            {(c.approval !== 'APPROVED') && <PapersButton car={c} onDone={load} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function PapersButton({ car, onDone }: { car: RentalCar; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy(true); setMsg('');
    try {
      const { fileToBase64 } = await import('../../lib/rentalFiles');
      const { uploadRentalPapers } = await import('../../lib/api/rentals');
      await uploadRentalPapers(car.id, await fileToBase64(f));
      setMsg('Papers sent. Zana will check them.');
      onDone();
    } catch (e) { setMsg(errText(e, 'Could not upload. Try a smaller file.')); }
    finally { setBusy(false); }
  };
  return (
    <div className="mt-2.5">
      <label className="block cursor-pointer rounded-xl border border-dashed border-zana-primary px-3 py-2 text-center text-xs font-extrabold text-zana-primary">
        {busy ? 'Uploading…' : car.hasPapers ? 'Replace registration and insurance papers' : 'Upload registration and insurance papers'}
        <input type="file" accept="image/*,application/pdf" className="hidden" disabled={busy} onChange={e => pick(e.target.files?.[0])} />
      </label>
      {msg && <p className="mt-1 text-center text-[11px] text-zana-muted">{msg}</p>}
    </div>
  );
}
