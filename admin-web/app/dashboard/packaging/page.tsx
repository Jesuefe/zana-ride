'use client';
import { useEffect, useState } from 'react';
import { compressImage } from '../../../lib/image';
import AdminShell from '../../../components/AdminShell';
import {
  getPackagingCatalog, createPackagingProduct, updatePackagingProduct, restockPackaging,
  getPackagingRequests, decidePackagingRequest, fulfilPackagingRequest, getPackagingReport, getMerchantPackagingStock,
} from '../../../lib/api/admin';

const CATS = ['FOOD_CONTAINER', 'TAKEAWAY_BOWL', 'PAPER_BAG', 'PLASTIC_BAG', 'CUP_BEVERAGE', 'CUTLERY', 'FOOD_WRAPPING', 'ACCESSORY'];
const label = (c: string) => c.replace(/_/g, ' ').toLowerCase().replace(/^\w/, x => x.toUpperCase());
const rwf = (n: number) => `${Number(n || 0).toLocaleString()} RWF`;

export default function PackagingAdminPage() {
  const [tab, setTab] = useState<'catalog' | 'merchants' | 'requests' | 'report'>('catalog');
  const [catalog, setCatalog] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [mstock, setMstock] = useState<any[]>([]);
  const [toast, setToast] = useState('');
  const [form, setForm] = useState({ name: '', category: 'FOOD_CONTAINER', unitPrice: '', unitCost: '', stock: '', minSupplyQty: '1', imageBase64: '' });

  const load = async () => {
    try {
      if (tab === 'catalog') setCatalog(await getPackagingCatalog());
      if (tab === 'merchants') setMstock(await getMerchantPackagingStock());
      if (tab === 'requests') setRequests(await getPackagingRequests());
      if (tab === 'report') setReport(await getPackagingReport());
    } catch (e: any) { setToast(e?.message ?? 'Could not load.'); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [tab]);
  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); setToast(''); await load(); } catch (e: any) { setToast(String(e?.message ?? 'Failed').replace(/_/g, ' ').toLowerCase()); }
  };

  return (
    <AdminShell>
      <div className="mx-auto max-w-5xl p-4">
        <h1 className="mb-3 text-xl font-black">Packaging</h1>
        <div className="mb-4 flex gap-2">
          {(['catalog', 'merchants', 'requests', 'report'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-lg px-4 py-2 text-sm font-bold ${tab === t ? 'bg-[#00A082] text-white' : 'bg-white text-slate-600'}`}>{t === 'catalog' ? 'Catalog & stock' : t === 'merchants' ? `Merchant stock${mstock.some(m => m.lowCount) ? ' •' : ''}` : t === 'requests' ? 'Supply requests' : 'Revenue & cost'}</button>
          ))}
        </div>
        {toast && <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-600">{toast}</p>}

        {tab === 'catalog' && (
          <>
            <div className="mb-4 grid gap-2 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-6">
              <input placeholder="Name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="rounded border p-2 sm:col-span-2" />
              <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className="rounded border p-2">{CATS.map(c => <option key={c} value={c}>{label(c)}</option>)}</select>
              <input placeholder="Sell price" inputMode="numeric" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value.replace(/\D/g, '') })} className="rounded border p-2" />
              <input placeholder="Cost" inputMode="numeric" value={form.unitCost} onChange={e => setForm({ ...form, unitCost: e.target.value.replace(/\D/g, '') })} className="rounded border p-2" />
              <input placeholder="Stock" inputMode="numeric" value={form.stock} onChange={e => setForm({ ...form, stock: e.target.value.replace(/\D/g, '') })} className="rounded border p-2" />
              <label className="flex cursor-pointer items-center gap-2 rounded border border-dashed p-2 text-xs text-slate-500 sm:col-span-6">
                {form.imageBase64 ? <img src={form.imageBase64} alt="" className="h-12 w-12 rounded object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded bg-slate-100">+</span>}
                <span>{form.imageBase64 ? 'Change picture' : 'Add a small picture of this packaging'}</span>
                <input type="file" accept="image/*" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (f) setForm({ ...form, imageBase64: await compressImage(f, 360) }); }} />
              </label>
              <button onClick={() => act(async () => { await createPackagingProduct({ ...form, unitPrice: Number(form.unitPrice), unitCost: Number(form.unitCost || 0), stock: Number(form.stock || 0), minSupplyQty: Number(form.minSupplyQty || 1) }); setForm({ ...form, name: '', unitPrice: '', unitCost: '', stock: '', imageBase64: '' }); })} className="rounded bg-[#00A082] p-2 font-bold text-white sm:col-span-6">Add packaging item</button>
            </div>
            <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left text-xs text-slate-500"><th className="p-3">Item</th><th>Category</th><th>Price</th><th>Cost</th><th>Stock</th><th>Status</th><th /></tr></thead>
                <tbody>{catalog.map(p => (
                  <tr key={p.id} className="border-b last:border-0">
                    <td className="p-3 font-semibold"><div className="flex items-center gap-2">
                      {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-10 w-10 rounded object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded bg-slate-100 text-[10px] text-slate-400">No pic</span>}
                      {p.name}</div></td><td>{label(p.category)}</td><td>{rwf(p.unitPrice)}</td><td>{rwf(p.unitCost)}</td>
                    <td className={p.stock <= p.minSupplyQty ? 'font-bold text-red-600' : ''}>{p.stock}</td>
                    <td>{p.active ? 'Active' : 'Inactive'}</td>
                    <td className="space-x-2 whitespace-nowrap p-3">
                      <button className="text-xs font-bold text-[#00866f]" onClick={() => { const q = Number(prompt('Add how many units to warehouse stock?') || 0); if (q > 0) act(() => restockPackaging(p.id, q, Number(prompt('Cost per unit (RWF)?', String(p.unitCost)) || p.unitCost))); }}>Restock</button>
                      <label className="cursor-pointer text-xs font-bold text-slate-600">Picture<input type="file" accept="image/*" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (f) act(async () => updatePackagingProduct(p.id, { imageBase64: await compressImage(f, 360) })); }} /></label>
                      <button className="text-xs font-bold text-slate-600" onClick={() => { const v = Number(prompt('New sell price (RWF). Applies to new orders only.', String(p.unitPrice))); if (Number.isInteger(v) && v >= 0) act(() => updatePackagingProduct(p.id, { unitPrice: v })); }}>Price</button>
                      <button className="text-xs font-bold text-red-600" onClick={() => act(() => updatePackagingProduct(p.id, { active: !p.active }))}>{p.active ? 'Deactivate' : 'Activate'}</button>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
              {catalog.length === 0 && <p className="p-4 text-sm text-slate-400">No packaging items yet.</p>}
            </div>
          </>
        )}

        {tab === 'merchants' && (
          <div className="space-y-3">
            {mstock.length === 0 && <p className="text-sm text-slate-400">No restaurant uses Zana packaging yet.</p>}
            {mstock.map(m => (
              <div key={m.merchantId} className="rounded-xl bg-white p-4 shadow-sm">
                <p className="mb-2 flex items-center justify-between font-bold">{m.businessName}{m.branch ? ` · ${m.branch}` : ''}
                  {m.lowCount > 0 ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-600">{m.lowCount} need refill</span> : <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-700">Stocked</span>}
                </p>
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-slate-500"><th>Box</th><th>Used on</th><th className="text-right">Received</th><th className="text-right">Used</th><th className="text-right">Left</th></tr></thead>
                  <tbody>{m.rows.map((r: any) => (
                    <tr key={r.packagingProductId} className="border-t">
                      <td className="py-1.5 font-semibold">{r.name}</td>
                      <td className="text-xs text-slate-500">{r.attachedTo.join(', ') || '—'}</td>
                      <td className="text-right">{r.received}</td><td className="text-right">{r.used}</td>
                      <td className={`text-right font-black ${r.out ? 'text-red-600' : r.low ? 'text-amber-600' : 'text-green-700'}`}>{r.left}{r.out ? ' · OUT' : r.low ? ' · LOW' : ''}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ))}
          </div>
        )}

        {tab === 'requests' && (
          <div className="space-y-3">
            {requests.length === 0 && <p className="text-sm text-slate-400">No supply requests.</p>}
            {requests.map(r => (
              <div key={r.id} className="rounded-xl bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between"><b>{r.merchant?.businessName}</b><span className="text-xs font-bold text-slate-500">{r.status}</span></div>
                <p className="mt-1 text-sm text-slate-600">{r.items.map((i: any) => `${i.packagingProduct.name} × ${i.quantity} (warehouse ${i.packagingProduct.stock})`).join(' · ')}</p>
                {r.note && <p className="text-xs text-slate-500">Note: {r.note}</p>}
                <div className="mt-2 flex gap-2">
                  {r.status === 'PENDING' && <>
                    <button onClick={() => act(() => decidePackagingRequest(r.id, true))} className="rounded bg-[#00A082] px-3 py-1.5 text-xs font-bold text-white">Approve</button>
                    <button onClick={() => { const n = prompt('Reason for rejecting (shown to the restaurant)') || undefined; act(() => decidePackagingRequest(r.id, false, n)); }} className="rounded bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600">Reject</button>
                  </>}
                  {r.status === 'APPROVED' && <button onClick={() => act(() => fulfilPackagingRequest(r.id))} className="rounded bg-[#00A082] px-3 py-1.5 text-xs font-bold text-white">Mark delivered & move stock</button>}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'report' && report && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-white p-4 shadow-sm"><p className="text-xs text-slate-500">Zana packaging revenue (restaurants)</p><p className="text-2xl font-black">{rwf(report.zanaPackaging.revenue)}</p><p className="text-xs text-slate-500">Cost {rwf(report.zanaPackaging.cost)} · Margin {rwf(report.zanaPackaging.margin)}</p></div>
            <div className="rounded-xl bg-white p-4 shadow-sm"><p className="text-xs text-slate-500">Retail packaging (paid to retailers)</p><p className="text-2xl font-black">{rwf(report.merchantPackaging.revenue)}</p></div>
            <div className="rounded-xl bg-white p-4 shadow-sm"><p className="text-xs text-slate-500">Packaging procurement spend (restocks)</p><p className="text-2xl font-black">{rwf(report.procurementSpend)}</p></div>
            <div className="rounded-xl bg-white p-4 shadow-sm"><p className="text-xs text-slate-500">Paid orders: {report.orders.count}</p><p className="text-sm">Total {rwf(report.orders.total)} · Delivery {rwf(report.orders.delivery)} · Packaging {rwf(report.orders.packaging)}</p></div>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
