'use client';

import { Box, Minus, Plus } from 'lucide-react';
import { PackagingCatalogItem } from '../lib/api/merchant';

export type DishPackaging = { pick: string; qty: string; name: string; price: string };
export const EMPTY_PACKAGING: DishPackaging = { pick: '', qty: '1', name: '', price: '' };

const rwf = (n: number) => `${n.toLocaleString()} RWF`;

// Packaging is chosen while the dish is being created or edited: one box (or your own packaging) per portion.
export default function DishPackagingPicker({ restaurant, catalog, value, onChange }: {
  restaurant: boolean; catalog: PackagingCatalogItem[]; value: DishPackaging; onChange: (v: DishPackaging) => void;
}) {
  const qty = Math.max(1, Number(value.qty || 1));
  const chosen = catalog.find(c => c.id === value.pick);
  return (
    <div className="rounded-xl bg-emerald-50 p-3">
      <p className="text-sm font-bold text-gray-900">📦 Packaging for this dish</p>
      <p className="mb-2 text-xs text-gray-500">{restaurant ? 'The customer pays for it on their bill, once per portion.' : 'Your own packaging charge, once per portion.'}</p>
      {restaurant ? (
        <>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <button type="button" onClick={() => onChange({ ...value, pick: '' })}
              className={`flex w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border bg-white p-2 text-center text-[11px] ${!value.pick ? 'border-zana-primary ring-2 ring-zana-primary' : 'border-gray-200'}`}>
              <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-gray-100 text-gray-300"><Box size={22} /></span>
              <span className="font-semibold text-gray-900">None</span>
            </button>
            {catalog.map(c => (
              <button type="button" key={c.id} onClick={() => onChange({ ...value, pick: c.id })}
                className={`flex w-24 shrink-0 flex-col items-center gap-1 rounded-xl border bg-white p-2 text-center text-[11px] ${value.pick === c.id ? 'border-zana-primary ring-2 ring-zana-primary' : 'border-gray-200'}`}>
                {c.imageUrl ? <img src={c.imageUrl} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-gray-100 text-gray-300"><Box size={22} /></span>}
                <span className="font-semibold leading-tight text-gray-900">{c.name}</span>
                <span className="text-gray-500">{rwf(c.unitPrice)}</span>
              </button>
            ))}
          </div>
          {catalog.length === 0 && <p className="text-xs text-gray-400">Zana has not listed any packaging yet.</p>}
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <input placeholder="Packaging name" value={value.name} onChange={e => onChange({ ...value, name: e.target.value })} className="rounded-lg border border-gray-200 bg-white p-2 text-sm" />
          <input placeholder="Price (RWF)" inputMode="numeric" value={value.price} onChange={e => onChange({ ...value, price: e.target.value.replace(/\D/g, '') })} className="rounded-lg border border-gray-200 bg-white p-2 text-sm" />
        </div>
      )}
      {(restaurant ? !!value.pick : !!value.name) && (
        <div className="mt-2 flex items-center justify-between rounded-lg bg-white p-2 text-sm">
          <span className="text-gray-600">Per portion{chosen ? ` · adds ${rwf(chosen.unitPrice * qty)}` : ''}</span>
          <span className="flex items-center gap-2">
            <button type="button" onClick={() => onChange({ ...value, qty: String(Math.max(1, qty - 1)) })} className="rounded-full bg-gray-100 p-1.5"><Minus size={14} /></button>
            <b className="w-5 text-center">{qty}</b>
            <button type="button" onClick={() => onChange({ ...value, qty: String(qty + 1) })} className="rounded-full bg-gray-100 p-1.5"><Plus size={14} /></button>
          </span>
        </div>
      )}
    </div>
  );
}
