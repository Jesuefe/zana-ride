'use client';
import { useState } from 'react';
import { adminEditProduct } from '../lib/api/admin';
import { compressImage } from '../lib/image';

export default function ProductEditor({ merchantId, product, onClose, onSaved }: { merchantId: string; product: any; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: product.name as string, price: String(product.price), stock: String(product.stock), description: (product.description ?? '') as string, available: !!product.available, spiceLevels: !!product.spiceLevels, image: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm';

  const save = async () => {
    setSaving(true); setError('');
    try {
      await adminEditProduct(merchantId, product.id, {
        name: f.name, price: Number(f.price), stock: Number(f.stock), description: f.description,
        available: f.available, spiceLevels: f.spiceLevels, imageBase64: f.image || undefined,
      });
      onSaved();
    } catch (e: any) { setError(String(e?.message ?? 'Could not save').replace(/_/g, ' ').toLowerCase()); setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-full w-full max-w-md space-y-2 overflow-y-auto rounded-2xl bg-white p-5">
        <h3 className="text-sm font-black">Edit product</h3>
        {(f.image || product.imageUrl) && <img src={f.image || product.imageUrl} alt="" className="h-32 w-full rounded-lg object-cover" />}
        <input type="file" accept="image/*" className="text-xs" onChange={async e => { const file = e.target.files?.[0]; if (file) { try { const image = await compressImage(file); setF(v => ({ ...v, image })); } catch { setError('Could not read that photo.'); } } }} />
        <input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Product name" className={input} />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-slate-500">Price (RWF)<input type="number" value={f.price} onChange={e => setF({ ...f, price: e.target.value })} className={input} /></label>
          <label className="text-xs text-slate-500">Stock<input type="number" value={f.stock} onChange={e => setF({ ...f, stock: e.target.value })} className={input} /></label>
        </div>
        <textarea value={f.description} onChange={e => setF({ ...f, description: e.target.value })} placeholder="Description" rows={2} className={input} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.available} onChange={e => setF({ ...f, available: e.target.checked })} /> Available to customers</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.spiceLevels} onChange={e => setF({ ...f, spiceLevels: e.target.checked })} /> Customer chooses spice level</label>
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={save} disabled={saving} className="flex-1 rounded-xl bg-[#00A082] py-2.5 text-sm font-bold text-white disabled:opacity-40">{saving ? 'Saving…' : 'Save changes'}</button>
          <button onClick={onClose} className="rounded-xl border border-slate-200 px-4 text-sm text-slate-600">Cancel</button>
        </div>
      </div>
    </div>
  );
}
