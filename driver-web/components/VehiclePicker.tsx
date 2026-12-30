'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api/client';

export const CAR_COLOURS = ['White', 'Black', 'Silver', 'Grey', 'Blue', 'Red', 'Green', 'Yellow'];

type Cat = { bodyTypes: { id: string; label: string }[]; vehicles: { id: string; make: string; model: string; bodyType: string; imageUrl: string | null }[] };
export type VehicleChoice = { make: string; model: string; color: string; bodyType: string };

// Body type -> model -> colour. "Other" lets the driver name a car that is not in the library yet;
// it is saved the same way, and Operations draw the missing picture later.
export default function VehiclePicker({ initial, saving, onSave, onChange, onFailed, onlyMoto }: { initial?: Partial<VehicleChoice>; saving?: boolean; onSave?: (c: VehicleChoice) => void; onChange?: (c: VehicleChoice | null) => void; onFailed?: () => void; onlyMoto?: boolean }) {
  const [cat, setCat] = useState<Cat | null>(null);
  const [failed, setFailed] = useState(false);
  const [bodyType, setBodyType] = useState(initial?.bodyType || '');
  const [pick, setPick] = useState(''); // catalogue id, or 'other'
  const [make, setMake] = useState(initial?.make || '');
  const [model, setModel] = useState(initial?.model || '');
  const [color, setColor] = useState(initial?.color || 'White');

  useEffect(() => { api.get<Cat>('/vehicle-catalogue').then(setCat).catch(() => { setFailed(true); onFailed?.(); }); }, []);
  const list = useMemo(() => (cat?.vehicles || []).filter(v => v.bodyType === bodyType), [cat, bodyType]);
  const chosen = cat?.vehicles.find(v => v.id === pick);
  const final: VehicleChoice | null = pick === 'other'
    ? (make.trim() && model.trim() && bodyType ? { make: make.trim(), model: model.trim(), color, bodyType } : null)
    : chosen ? { make: chosen.make, model: chosen.model, color, bodyType } : null;

  const key = final ? `${final.make}|${final.model}|${final.color}|${final.bodyType}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { onChange?.(final); }, [key]);

  if (failed) return <p className="text-sm text-rose-700">Could not load the vehicle list. Try again in a moment.</p>;
  if (!cat) return <p className="text-sm text-slate-500">Loading vehicle list…</p>;

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1 text-xs font-bold text-slate-600">1. Body type</p>
        <div className="flex flex-wrap gap-1.5">
          {cat.bodyTypes.filter(b => onlyMoto === undefined || (onlyMoto ? b.id === 'moto' : b.id !== 'moto')).map(b => <button key={b.id} type="button" onClick={() => { setBodyType(b.id); setPick(''); }} className={`rounded-full border px-3 py-1 text-xs font-bold ${bodyType === b.id ? 'border-zana-primary bg-zana-primary text-white' : 'border-slate-300 text-slate-700'}`}>{b.label}</button>)}
        </div>
      </div>
      {bodyType && (
        <div>
          <p className="mb-1 text-xs font-bold text-slate-600">2. Model</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {list.map(v => (
              <button key={v.id} type="button" onClick={() => setPick(v.id)} className={`rounded-lg border p-1.5 text-center ${pick === v.id ? 'border-zana-primary bg-zana-primary-light' : 'border-slate-200 bg-white'}`}>
                {v.imageUrl && <img src={v.imageUrl} alt={`${v.make} ${v.model}`} loading="lazy" className="mx-auto h-12 w-full object-contain" />}
                <span className="mt-1 block text-[11px] font-bold leading-tight text-slate-800">{v.make} {v.model}</span>
              </button>
            ))}
            <button type="button" onClick={() => setPick('other')} className={`rounded-lg border border-dashed p-1.5 text-xs font-bold ${pick === 'other' ? 'border-zana-primary bg-zana-primary-light' : 'border-slate-300 text-slate-600'}`}>Other (not listed)</button>
          </div>
          {pick === 'other' && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input value={make} onChange={e => setMake(e.target.value)} maxLength={40} placeholder="Make (e.g. Honda)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <input value={model} onChange={e => setModel(e.target.value)} maxLength={40} placeholder="Model (e.g. Fit)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
          )}
        </div>
      )}
      {pick && (
        <div>
          <p className="mb-1 text-xs font-bold text-slate-600">3. Colour</p>
          <div className="flex flex-wrap gap-1.5">
            {CAR_COLOURS.map(c => <button key={c} type="button" onClick={() => setColor(c)} className={`rounded-full border px-3 py-1 text-xs font-bold ${color === c ? 'border-zana-primary bg-zana-primary text-white' : 'border-slate-300 text-slate-700'}`}>{c}</button>)}
          </div>
        </div>
      )}
      {onSave && <button type="button" disabled={!final || saving} onClick={() => final && onSave(final)} className="w-full rounded-lg bg-zana-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-40">{saving ? 'Saving…' : 'Save vehicle'}</button>}
    </div>
  );
}
