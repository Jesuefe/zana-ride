'use client';
import { useState } from 'react';
import { Camera, ClipboardList, Plus, X } from 'lucide-react';
import { adminAddProduct, saveMerchantContainer } from '../lib/api/admin';
import { compressImage } from '../lib/image';

type Row = { key: number; name: string; price: string; stock: string; description: string; image: string; spice: boolean; container: string; error?: string };

let nextKey = 1;
const blank = (over: Partial<Row> = {}): Row => ({ key: nextKey++, name: '', price: '', stock: '', description: '', image: '', spice: false, container: '', ...over });
const isEmpty = (r: Row) => !r.name && !r.price && !r.image && !r.description;
const nameFromFile = (f: string) => {
  const n = f.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  // Camera and WhatsApp file names are not product names.
  return /^(img|dsc|pxl|screenshot|photo|image|whatsapp)\b|^\d/i.test(n) ? '' : n;
};
const input = 'w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm';

export default function ProductUploader({ merchantId, existingNames, catalog, onSaved }: { merchantId: string; existingNames: string[]; catalog: { id: string; name: string; unitPrice: number }[]; onSaved: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [paste, setPaste] = useState<string | null>(null);
  const [defaultStock, setDefaultStock] = useState('');
  const [defaultContainer, setDefaultContainer] = useState('');
  const [saving, setSaving] = useState('');
  const [note, setNote] = useState('');
  const taken = new Set(existingNames.map(n => n.trim().toLowerCase()));

  const set = (key: number, patch: Partial<Row>) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...patch, error: undefined } : r));
  const append = (more: Row[]) => setRows(rs => [...rs.filter(r => !isEmpty(r)), ...more]);

  const addPhotos = async (files: FileList | null) => {
    const added: Row[] = [];
    for (const f of Array.from(files ?? [])) {
      try { added.push(blank({ image: await compressImage(f), name: nameFromFile(f.name) })); }
      catch { setNote(`Could not read ${f.name}.`); }
    }
    append(added);
  };

  const setPhoto = async (key: number, file?: File) => {
    if (!file) return;
    try { set(key, { image: await compressImage(file) }); } catch { setNote(`Could not read ${file.name}.`); }
  };

  // One product per line: name, price, stock, description. Spreadsheet cells paste as tabs.
  const importList = () => {
    append((paste ?? '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
      const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
      const [name = '', price = '', stock = '', ...rest] = line.split(sep).map(s => s.trim());
      return blank({ name, price: price.replace(/[^\d]/g, ''), stock: stock.replace(/[^\d]/g, ''), description: rest.join(', ') });
    }));
    setPaste(null);
  };

  const problem = (r: Row) => {
    if (!r.name.trim()) return 'Add a name.';
    if (!(Number.isInteger(Number(r.price)) && Number(r.price) >= 50)) return 'Check the price (at least 50 RWF, no commas).';
    const stock = r.stock || defaultStock;
    if (stock === '' || !Number.isInteger(Number(stock)) || Number(stock) < 0) return 'Add the stock.';
    return '';
  };

  const save = async () => {
    const todo = rows.filter(r => !isEmpty(r));
    const checked = todo.map(r => ({ ...r, error: problem(r) || undefined }));
    setRows(checked);
    if (checked.some(r => r.error)) { setNote('Fix the marked rows, then save again.'); return; }
    let done = 0, noPhoto = 0, noContainer = 0, failed = 0;
    for (let i = 0; i < checked.length; i++) {
      const r = checked[i];
      setSaving(`Saving ${i + 1} of ${checked.length}…`);
      try {
        const p = await adminAddProduct(merchantId, {
          name: r.name.trim(), price: Number(r.price), stock: Number(r.stock || defaultStock),
          description: r.description.trim() || undefined, spiceLevels: r.spice, imageBase64: r.image || undefined,
        });
        done++;
        if (r.image && !p?.imageUrl) noPhoto++;
        const container = r.container === 'none' ? '' : r.container || defaultContainer;
        if (container) {
          // The product is already saved, so a failure here must not re-queue the row.
          try { await saveMerchantContainer(merchantId, { scope: 'ITEM', productId: p.id, packagingProductId: container, quantityPer: 1 }); }
          catch { noContainer++; }
        }
        // Drop each saved row at once so pressing save again cannot duplicate it.
        setRows(rs => rs.filter(x => x.key !== r.key));
      } catch (e: any) {
        failed++;
        setRows(rs => rs.map(x => x.key === r.key ? { ...x, error: String(e?.message ?? 'Failed').replace(/_/g, ' ').toLowerCase() } : x));
      }
    }
    setSaving('');
    setNote(`${done} product${done === 1 ? '' : 's'} added and live.${noPhoto ? ` ${noPhoto} saved without a photo: add it with Edit.` : ''}${noContainer ? ` ${noContainer} saved without its container: assign it on the menu below.` : ''}${failed ? ` ${failed} failed, still listed above.` : ''}`);
    onSaved();
  };

  const count = rows.filter(r => !isEmpty(r)).length;
  return (
    <div className="mb-3 rounded-xl bg-white p-4 shadow-sm">
      <h3 className="text-sm font-black">Add products for this merchant</h3>
      <p className="mt-0.5 text-xs text-slate-500">Pick several photos at once, paste a price list, or type them in. Products you add go live straight away.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#00A082] px-3 py-2 text-xs font-bold text-white">
          <Camera size={14} /> Add photos
          <input type="file" accept="image/*" multiple className="hidden" disabled={!!saving} onChange={e => { addPhotos(e.target.files); e.target.value = ''; }} />
        </label>
        <button disabled={!!saving} onClick={() => setPaste(paste === null ? '' : null)} className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700"><ClipboardList size={14} /> Paste a list</button>
        <button disabled={!!saving} onClick={() => setRows(rs => [...rs, blank()])} className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700"><Plus size={14} /> Add one</button>
      </div>
      {paste !== null && (
        <div className="mt-3">
          <textarea value={paste} onChange={e => setPaste(e.target.value)} rows={5} className={input} placeholder={'One per line: name; price; stock; description\nJollof rice; 3500; 20; With chicken'} />
          <button onClick={importList} disabled={!paste.trim()} className="mt-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Turn into rows</button>
        </div>
      )}
      {rows.length > 0 && (
        <>
          <label className="mt-3 flex items-center gap-2 text-xs text-slate-600">Stock for rows left blank
            <input type="number" min={0} value={defaultStock} onChange={e => setDefaultStock(e.target.value)} className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-sm" />
          </label>
          {catalog.length > 0 && (
            <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">Container for all rows
              <select value={defaultContainer} onChange={e => setDefaultContainer(e.target.value)} className="min-w-0 rounded-lg border border-slate-200 px-2 py-1 text-sm">
                <option value="">No container</option>
                {catalog.map(c => <option key={c.id} value={c.id}>{c.name} ({c.unitPrice.toLocaleString()} RWF)</option>)}
              </select>
            </label>
          )}
          <div className="mt-2 space-y-2">
            {rows.map(r => (
              <div key={r.key} className={`flex gap-3 rounded-xl border p-3 ${r.error ? 'border-red-300 bg-red-50' : 'border-slate-200'}`}>
                <label className="flex h-20 w-20 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                  {r.image ? <img src={r.image} alt="" className="h-full w-full object-cover" /> : <Camera size={18} className="text-slate-400" />}
                  <input type="file" accept="image/*" className="hidden" onChange={e => setPhoto(r.key, e.target.files?.[0])} />
                </label>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <input value={r.name} onChange={e => set(r.key, { name: e.target.value })} placeholder="Product name" className={input} />
                  <div className="grid grid-cols-2 gap-1.5">
                    <input type="number" value={r.price} onChange={e => set(r.key, { price: e.target.value })} placeholder="Price (RWF)" className={input} />
                    <input type="number" value={r.stock} onChange={e => set(r.key, { stock: e.target.value })} placeholder="Stock" className={input} />
                  </div>
                  <input value={r.description} onChange={e => set(r.key, { description: e.target.value })} placeholder="Description (optional)" className={input} />
                  {catalog.length > 0 && (
                    <select aria-label="Container" value={r.container} onChange={e => set(r.key, { container: e.target.value })} className={input}>
                      <option value="">{defaultContainer ? 'Container: same as all rows' : 'No container'}</option>
                      {defaultContainer && <option value="none">No container</option>}
                      {catalog.map(c => <option key={c.id} value={c.id}>{c.name} ({c.unitPrice.toLocaleString()} RWF)</option>)}
                    </select>
                  )}
                  <label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={r.spice} onChange={e => set(r.key, { spice: e.target.checked })} /> Customer chooses spice level</label>
                  {taken.has(r.name.trim().toLowerCase()) && <p className="text-xs font-semibold text-amber-700">This shop already has a product with this name.</p>}
                  {r.error && <p className="text-xs font-semibold text-red-600">{r.error}</p>}
                </div>
                <button disabled={!!saving} onClick={() => setRows(rs => rs.filter(x => x.key !== r.key))} aria-label="Remove row" className="self-start text-slate-400"><X size={16} /></button>
              </div>
            ))}
          </div>
          <button onClick={save} disabled={!!saving || count === 0} className="mt-3 w-full rounded-xl bg-[#00A082] py-2.5 text-sm font-bold text-white disabled:opacity-40">{saving || `Save ${count} product${count === 1 ? '' : 's'}`}</button>
        </>
      )}
      {note && <p className="mt-2 text-xs font-semibold text-slate-700">{note}</p>}
    </div>
  );
}
