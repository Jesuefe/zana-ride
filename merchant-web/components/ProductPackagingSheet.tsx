'use client';

import { useEffect, useState } from 'react';
import { Box, X, Trash2 } from 'lucide-react';
import {
  Product, PackagingOverview, PackagingCatalogItem, fetchPackaging, fetchPackagingCatalog,
  savePackagingRule, deletePackagingRule,
} from '../lib/api/merchant';

const rwf = (n: number) => `${n.toLocaleString()} RWF`;
const Thumb = ({ url, size = 44 }: { url?: string | null; size?: number }) => url
  ? <img src={url} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-lg object-cover" />
  : <span style={{ width: size, height: size }} className="flex shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-300"><Box size={size / 2} /></span>;

// Choose which packaging one dish uses, straight from the product list.
export default function ProductPackagingSheet({ product, onClose }: { product: Product; onClose: () => void }) {
  const [data, setData] = useState<PackagingOverview | null>(null);
  const [catalog, setCatalog] = useState<PackagingCatalogItem[]>([]);
  const [pick, setPick] = useState('');
  const [qty, setQty] = useState('1');
  const [custom, setCustom] = useState({ name: '', price: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const d = await fetchPackaging();
      setData(d);
      if (d.merchantType === 'RESTAURANT') setCatalog(await fetchPackagingCatalog());
    } catch (e: any) { setError(e?.message ?? 'Could not load packaging.'); }
  };
  useEffect(() => { load(); }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); await load(); } catch (e: any) { setError(String(e?.message ?? 'Something went wrong').replace(/_/g, ' ').toLowerCase()); }
    setBusy(false);
  };

  const mine = (data?.rules ?? []).filter(r => r.scope === 'ITEM' && r.productId === product.id);
  const restaurant = data?.merchantType === 'RESTAURANT';

  const add = () => run(async () => {
    await savePackagingRule({
      scope: 'ITEM', productId: product.id, quantityPer: Number(qty || 1),
      ...(restaurant ? { packagingProductId: pick } : { customName: custom.name, customUnitPrice: Number(custom.price) }),
    });
    setPick(''); setCustom({ name: '', price: '' }); setQty('1');
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40 sm:items-center sm:justify-center" onClick={onClose}>
      <div className="max-h-[85vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 sm:max-w-md sm:rounded-3xl" onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between">
          <div><p className="text-xs font-bold uppercase tracking-wide text-gray-400">Packaging for</p><h3 className="text-lg font-black text-gray-900">{product.name}</h3></div>
          <button onClick={onClose} aria-label="Close"><X size={20} className="text-gray-400" /></button>
        </div>
        {error && <p className="mb-2 rounded-lg bg-red-50 p-2 text-xs text-red-600">{error}</p>}
        {!data ? <p className="text-sm text-gray-400">Loading…</p> : (
          <>
            <p className="mb-3 text-xs text-gray-500">
              {restaurant ? 'Pick the Zana packaging this dish uses. It is added to the customer’s bill for each portion ordered.' : 'Add your own packaging charge for this item.'}
            </p>
            {mine.length > 0 && (
              <ul className="mb-4 space-y-2">
                {mine.map(r => (
                  <li key={r.id} className="flex items-center gap-3 rounded-xl border border-gray-100 p-2.5 text-sm">
                    <Thumb url={r.packagingProduct?.imageUrl} />
                    <div className="min-w-0 flex-1"><p className="truncate font-semibold text-gray-900">{r.packagingProduct?.name ?? r.customName} × {r.quantityPer}</p>
                      <p className="text-[11px] text-gray-500">{rwf(r.packagingProduct?.unitPrice ?? r.customUnitPrice ?? 0)} each</p></div>
                    <button disabled={busy} onClick={() => run(() => deletePackagingRule(r.id))} aria-label="Remove" className="text-gray-400"><Trash2 size={16} /></button>
                  </li>
                ))}
              </ul>
            )}
            {restaurant ? (
              <div className="grid grid-cols-3 gap-2">
                {catalog.map(c => (
                  <button type="button" key={c.id} onClick={() => setPick(c.id)}
                    className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-center text-[11px] ${pick === c.id ? 'border-zana-primary ring-2 ring-zana-primary' : 'border-gray-200'}`}>
                    <Thumb url={c.imageUrl} size={56} /><span className="font-semibold leading-tight text-gray-900">{c.name}</span><span className="text-gray-500">{rwf(c.unitPrice)}</span>
                  </button>
                ))}
                {catalog.length === 0 && <p className="col-span-3 text-xs text-gray-400">Zana has not listed any packaging yet.</p>}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Packaging name" value={custom.name} onChange={e => setCustom({ ...custom, name: e.target.value })} className="rounded-lg border border-gray-200 p-2 text-sm" />
                <input placeholder="Price (RWF)" inputMode="numeric" value={custom.price} onChange={e => setCustom({ ...custom, price: e.target.value.replace(/\D/g, '') })} className="rounded-lg border border-gray-200 p-2 text-sm" />
              </div>
            )}
            <div className="mt-3 flex gap-2">
              <input aria-label="Quantity per portion" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value.replace(/\D/g, ''))} className="w-20 rounded-lg border border-gray-200 p-2 text-center text-sm" />
              <button onClick={add} disabled={busy || (restaurant ? !pick : !custom.name || !custom.price)} className="flex-1 rounded-lg bg-zana-primary p-2.5 text-sm font-bold text-white disabled:opacity-40">Add to this dish</button>
            </div>
            <p className="mt-2 text-[11px] text-gray-400">Quantity = how many of this packaging one portion needs.</p>
          </>
        )}
      </div>
    </div>
  );
}
