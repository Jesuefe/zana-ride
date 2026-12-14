'use client';
import { useState } from 'react';
import { X } from 'lucide-react';
import { saveMerchantContainer, removeMerchantContainer, type MerchantContainers } from '../lib/api/admin';

// The containers one product uses, shown under it on the merchant's menu.
export default function ProductContainers({ merchantId, productId, data, onChanged }: { merchantId: string; productId: string; data: MerchantContainers; onChanged: () => Promise<unknown> | void }) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState('');
  const [custom, setCustom] = useState({ name: '', price: '' });
  const [qty, setQty] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const restaurant = data.merchantType === 'RESTAURANT';
  const mine = data.rules.filter(r => r.scope === 'ITEM' && r.productId === productId);
  // Containers already charged for this dish, and ones charged once on every order of the shop.
  const added = new Set(mine.map(r => r.packagingProductId).filter(Boolean));
  const everyOrder = data.rules.filter(r => r.scope === 'ORDER' && r.enabled);
  const sameName = !restaurant && mine.some(r => String(r.customName).trim().toLowerCase() === custom.name.trim().toLowerCase());
  const incomplete = restaurant ? !pick : !custom.name.trim() || custom.price === '';
  const allAdded = restaurant && data.catalog.length > 0 && data.catalog.every(c => added.has(c.id));
  const input = 'rounded-lg border border-slate-200 px-2 py-1.5 text-xs';

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); await onChanged(); setPick(''); setCustom({ name: '', price: '' }); setOpen(false); }
    catch (e: any) { setError(String(e?.message ?? 'Could not save').replace(/_/g, ' ').toLowerCase()); }
    setBusy(false);
  };

  const save = () => saveMerchantContainer(merchantId, { scope: 'ITEM', productId, quantityPer: Number(qty || 1), ...(restaurant ? { packagingProductId: pick } : { customName: custom.name.trim(), customUnitPrice: Number(custom.price) }) });
  // Save the new one first, so a failure never leaves the dish with no container.
  const replace = async () => {
    await save();
    try { for (const r of mine) await removeMerchantContainer(merchantId, r.id); }
    catch (e) { await onChanged(); throw e; }
  };

  return (
    <div className="mt-2 border-t border-slate-100 pt-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {mine.map(r => (
          <span key={r.id} className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
            {r.packagingProduct?.name ?? r.customName} × {r.quantityPer} · {Number(r.packagingProduct?.unitPrice ?? r.customUnitPrice ?? 0).toLocaleString()} RWF{r.enabled ? '' : ' (off)'}
            <button disabled={busy} aria-label="Remove container" onClick={() => run(() => removeMerchantContainer(merchantId, r.id))}><X size={12} /></button>
          </span>
        ))}
        {mine.length === 0 && <span className="text-[11px] text-slate-400">No container</span>}
        {everyOrder.map(r => <span key={r.id} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600">Also on every order: {r.packagingProduct?.name ?? r.customName} × {r.quantityPer}</span>)}
        <button onClick={() => setOpen(!open)} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700">{open ? 'Close' : mine.length ? 'Change' : '+ Container'}</button>
      </div>
      {open && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {restaurant ? (
            <select aria-label="Container" value={pick} onChange={e => setPick(e.target.value)} className={`${input} min-w-0 flex-1`}>
              <option value="">Choose a container</option>
              {data.catalog.map(c => <option key={c.id} value={c.id} disabled={added.has(c.id)}>{c.name} ({c.unitPrice.toLocaleString()} RWF){added.has(c.id) ? ' - already added' : ''}</option>)}
            </select>
          ) : (
            <>
              <input placeholder="Container name" value={custom.name} onChange={e => setCustom({ ...custom, name: e.target.value })} className={`${input} min-w-0 flex-1`} />
              <input placeholder="Price (RWF)" type="number" min={0} value={custom.price} onChange={e => setCustom({ ...custom, price: e.target.value })} className={`${input} w-24`} />
            </>
          )}
          <input aria-label="Containers per portion" type="number" min={1} value={qty} onChange={e => setQty(e.target.value)} className={`${input} w-14`} />
          {mine.length === 0 ? (
            <button disabled={busy || incomplete} onClick={() => run(save)} className="rounded-lg bg-[#00A082] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Assign</button>
          ) : (
            <>
              <button disabled={busy || incomplete || sameName} onClick={() => run(replace)} className="rounded-lg bg-[#00A082] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Replace</button>
              <button disabled={busy || incomplete || sameName} onClick={() => run(save)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40">Add as extra</button>
            </>
          )}
          {sameName && <p className="w-full text-xs text-amber-700">That container is already added to this product.</p>}
          {allAdded && <p className="w-full text-xs text-amber-700">Every listed container is already added to this product.</p>}
          {restaurant && data.catalog.length === 0 && <p className="w-full text-xs text-amber-700">No containers listed yet. Add them under Packaging first.</p>}
        </div>
      )}
      {error && <p className="mt-1 text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}
