'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Camera } from 'lucide-react';
import { Catalogue, CatalogueVehicle, addRentalCar, errText, fetchCatalogue, uploadRentalPapers, uploadRentalPhoto } from '../../../lib/api/rentals';
import { fileToBase64 } from '../../../lib/rentalFiles';
import { compressImage } from '../../../lib/image';

const COLOURS = ['White', 'Black', 'Silver', 'Grey', 'Blue', 'Red', 'Green', 'Other'];

export default function AddCarPage() {
  const router = useRouter();
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [body, setBody] = useState('suv');
  const [pick, setPick] = useState<CatalogueVehicle | 'other' | null>(null);
  const [make, setMake] = useState(''); const [model, setModel] = useState('');
  const [colour, setColour] = useState('White'); const [plate, setPlate] = useState('');
  const [price, setPrice] = useState(''); const [selfDrive, setSelfDrive] = useState(true);
  const [driverOn, setDriverOn] = useState(false); const [driverPrice, setDriverPrice] = useState('');
  const [area, setArea] = useState('');
  const [papers, setPapers] = useState<File | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');

  useEffect(() => { fetchCatalogue().then(c => { setCat(c); if (c.bodyTypes[0] && !c.bodyTypes.some(b => b.id === 'suv')) setBody(c.bodyTypes[0].id); }).catch(() => setCat({ version: 0, bodyTypes: [], vehicles: [] })); }, []);
  const list = useMemo(() => (cat?.vehicles ?? []).filter(v => v.bodyType === body), [cat, body]);

  const deposit = Math.round((Number(price) || 0) * 0.3);

  const save = async () => {
    setErr('');
    const m = pick && pick !== 'other' ? pick : null;
    const mk = m ? m.make : make.trim(); const md = m ? m.model : model.trim();
    if (!pick) return setErr('Pick the car model, or choose “Other”.');
    if (!mk || !md) return setErr('Type the make and model.');
    if (!plate.trim()) return setErr('Type the number plate.');
    if (!(Number(price) >= 5000)) return setErr('Type the price per day (at least 5,000 RWF).');
    if (!selfDrive && !driverOn) return setErr('Offer self-drive, a driver, or both.');
    if (driverOn && !(Number(driverPrice) >= 0 && driverPrice !== '')) return setErr('Type the driver add-on per day.');
    setBusy(true);
    try {
      const car = await addRentalCar({
        catalogueId: m?.id, make: mk, model: md, bodyType: m ? m.bodyType : body, color: colour, plate: plate.trim(),
        pricePerDay: Number(price), selfDrive, driverPerDay: driverOn ? Number(driverPrice) : null, pickupArea: area.trim() || undefined, imageUrl: m?.imageUrl,
      });
      // The car exists now; papers and photos are best-effort so a slow upload never loses the car.
      const notes: string[] = [];
      if (papers) { try { await uploadRentalPapers(car.id, await fileToBase64(papers)); } catch { notes.push('papers'); } }
      for (const f of photos) { try { await uploadRentalPhoto(car.id, await compressImage(f)); } catch { notes.push('a photo'); } }
      router.replace(notes.length ? '/fleet?note=upload' : '/fleet');
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-[#fbf9f3] px-4 pt-12 pb-32">
      <div className="flex items-center gap-3">
        <button onClick={() => router.back()} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e3e8e2] bg-white"><ArrowLeft size={18} /></button>
        <h1 className="text-xl font-extrabold text-[#17342b]">Add a car</h1>
      </div>

      <h2 className="mt-5 text-[11px] font-extrabold tracking-[1.5px] text-zana-muted">1. PICK THE MODEL FROM OUR LIST</h2>
      <div className="mt-2 flex flex-wrap gap-2">
        {(cat?.bodyTypes ?? []).map(b => (
          <button key={b.id} onClick={() => { setBody(b.id); setPick(null); }} className={`rounded-full px-3.5 py-2 text-xs font-extrabold ${body === b.id ? 'bg-zana-primary text-white' : 'border border-[#e3e8e2] bg-white text-[#17342b]'}`}>{b.label}</button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {list.map(v => (
          <button key={v.id} onClick={() => setPick(v)} className={`rounded-2xl border-2 bg-white p-2 text-center ${pick !== 'other' && pick?.id === v.id ? 'border-zana-primary bg-[#e4f2ec]' : 'border-[#e3e8e2]'}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={v.imageUrl} alt="" className="mx-auto h-12 w-full object-contain" />
            <div className="mt-1 text-[11px] font-extrabold leading-tight text-[#17342b]">{v.make} {v.model}</div>
          </button>
        ))}
        <button onClick={() => setPick('other')} className={`flex items-center justify-center rounded-2xl border-2 border-dashed p-2 text-center text-[11px] font-extrabold ${pick === 'other' ? 'border-zana-primary bg-[#e4f2ec]' : 'border-[#d9ded8] bg-white'} text-[#17342b]`}>Other<br />(not listed)</button>
      </div>
      {pick === 'other' && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Field label="MAKE" value={make} set={setMake} ph="Toyota" />
          <Field label="MODEL" value={model} set={setModel} ph="Vitz" />
        </div>
      )}

      <h2 className="mt-6 text-[11px] font-extrabold tracking-[1.5px] text-zana-muted">2. DETAILS</h2>
      <div className="mt-2 flex flex-wrap gap-2">
        {COLOURS.map(c => <button key={c} onClick={() => setColour(c)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${colour === c ? 'bg-[#17342b] text-white' : 'border border-[#e3e8e2] bg-white text-[#17342b]'}`}>{c}</button>)}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Field label="PLATE" value={plate} set={v => setPlate(v.toUpperCase())} ph="RAD 123A" />
        <Field label="PRICE PER DAY (RWF)" value={price} set={v => setPrice(v.replace(/\D/g, ''))} ph="70000" inputMode="numeric" />
      </div>
      <Field label="PICK-UP AREA (OPTIONAL)" value={area} set={setArea} ph="Kimironko" className="mt-2" />

      <div className="mt-3 space-y-2">
        <Toggle on={selfDrive} set={setSelfDrive} title="Self-drive" sub="The customer drives. You check their licence and ID at pick-up." />
        <Toggle on={driverOn} set={setDriverOn} title="With a driver" sub="You provide and manage the driver. Zana does not assign drivers." />
        {driverOn && <Field label="DRIVER ADD-ON PER DAY (RWF)" value={driverPrice} set={v => setDriverPrice(v.replace(/\D/g, ''))} ph="15000" inputMode="numeric" />}
      </div>

      <div className="mt-4 rounded-2xl border border-[#c7e3d6] bg-[#e4f2ec] p-3 text-xs leading-5 text-[#145c44]">
        Security deposit is 30% of the price{deposit ? ` (${deposit.toLocaleString()} RWF a day)` : ''}. Zana holds it and refunds it to the customer, or to you if you report damage. Customers pay you the rental price at pick-up.
      </div>

      <h2 className="mt-6 text-[11px] font-extrabold tracking-[1.5px] text-zana-muted">3. PAPERS AND PHOTOS</h2>
      <label className="mt-2 block cursor-pointer rounded-2xl border border-dashed border-zana-primary bg-white p-3 text-center text-xs font-extrabold text-zana-primary">
        {papers ? `Papers: ${papers.name}` : 'Registration and insurance papers (photo or PDF)'}
        <input type="file" accept="image/*,application/pdf" className="hidden" onChange={e => setPapers(e.target.files?.[0] ?? null)} />
      </label>
      <label className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-[#d9ded8] bg-white p-3 text-xs font-extrabold text-[#17342b]">
        <Camera size={16} /> {photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'} added` : 'Add up to 4 photos of the car'}
        <input type="file" accept="image/*" multiple className="hidden" onChange={e => setPhotos(Array.from(e.target.files ?? []).slice(0, 4))} />
      </label>
      <p className="mt-2 text-[11px] text-zana-muted">Zana checks the papers before the car goes live. You can add them later from your fleet.</p>

      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
      <div className="fixed bottom-[72px] left-1/2 w-full max-w-[480px] -translate-x-1/2 bg-gradient-to-t from-[#fbf9f3] via-[#fbf9f3] to-transparent px-4 pb-3 pt-6">
        <button onClick={save} disabled={busy} className="h-14 w-full rounded-full bg-zana-primary text-sm font-extrabold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Save car'}</button>
      </div>
    </div>
  );
}

function Field({ label, value, set, ph, inputMode, className = '' }: { label: string; value: string; set: (v: string) => void; ph?: string; inputMode?: 'numeric'; className?: string }) {
  return (
    <label className={`block rounded-2xl border border-[#e3e8e2] bg-white px-3 py-2 ${className}`}>
      <span className="block text-[10px] font-extrabold tracking-[1.5px] text-zana-muted">{label}</span>
      <input value={value} onChange={e => set(e.target.value)} placeholder={ph} inputMode={inputMode} className="mt-0.5 w-full bg-transparent text-sm font-bold text-[#17342b] outline-none" />
    </label>
  );
}

function Toggle({ on, set, title, sub }: { on: boolean; set: (v: boolean) => void; title: string; sub: string }) {
  return (
    <button type="button" onClick={() => set(!on)} className={`flex w-full items-center gap-3 rounded-2xl border-2 bg-white p-3 text-left ${on ? 'border-zana-primary' : 'border-[#e3e8e2]'}`}>
      <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-black ${on ? 'bg-zana-primary text-white' : 'border border-[#d9ded8]'}`}>{on ? '✓' : ''}</span>
      <span><span className="block text-sm font-extrabold text-[#17342b]">{title}</span><span className="block text-[11px] text-zana-muted">{sub}</span></span>
    </button>
  );
}
