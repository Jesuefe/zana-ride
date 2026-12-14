'use client';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Clock, Copy, Package, Phone, Plus, Search, Truck, Warehouse, X } from 'lucide-react';
import { compressImage } from '../../../lib/image';
import AdminShell from '../../../components/AdminShell';
import {
  getPackagingCatalog, createPackagingProduct, updatePackagingProduct, restockPackaging,
  getPackagingRequests, decidePackagingRequest, getPackagingReport, getMerchantPackagingStock,
  getPackagingOverview, dispatchPackaging, recallPackaging, setPackagingCapacity,
} from '../../../lib/api/admin';

const CATS = ['FOOD_CONTAINER', 'TAKEAWAY_BOWL', 'PAPER_BAG', 'PLASTIC_BAG', 'CUP_BEVERAGE', 'CUTLERY', 'FOOD_WRAPPING', 'ACCESSORY'];
const label = (c: string) => c.replace(/_/g, ' ').toLowerCase().replace(/^\w/, x => x.toUpperCase());
const rwf = (n: number) => `${Number(n || 0).toLocaleString()} RWF`;
const ago = (iso?: string | null) => {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
};
const hoursSince = (iso?: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : 0);
const OVERDUE_H = 3;
type Tab = 'deliveries' | 'merchants' | 'warehouse' | 'finance';

function Kpi({ title, value, sub, tone = 'slate', onClick }: { title: string; value: React.ReactNode; sub?: string; tone?: 'slate' | 'red' | 'amber' | 'green' | 'blue'; onClick?: () => void }) {
  const ring = { slate: 'border-slate-200', red: 'border-red-300 bg-red-50/40', amber: 'border-amber-300 bg-amber-50/40', green: 'border-green-300 bg-green-50/40', blue: 'border-blue-300 bg-blue-50/40' }[tone];
  return (
    <button onClick={onClick} className={`rounded-2xl border bg-white p-4 text-left shadow-sm transition ${ring} ${onClick ? 'hover:shadow-md' : 'cursor-default'}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      <p className="mt-1 text-2xl font-black text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </button>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between"><h3 className="text-lg font-black">{title}</h3><button onClick={onClose} className="rounded-full p-1 hover:bg-slate-100"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

export default function PackagingAdminPage() {
  const [tab, setTab] = useState<Tab>('deliveries');
  const [overview, setOverview] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [mstock, setMstock] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [toast, setToast] = useState('');
  const [q, setQ] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'refill'>('all');
  const [catFilter, setCatFilter] = useState('ALL');
  const [limit, setLimit] = useState(10);
  const [picked, setPicked] = useState<string[]>([]);
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [dispatchForm, setDispatchForm] = useState({ carrierName: '', carrierPhone: '', deliveryFee: '' });
  const [dispatched, setDispatched] = useState<any[] | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const [approve, setApprove] = useState<{ r: any; q: Record<string, string>; note: string } | null>(null);
  const [cap, setCap] = useState<{ m: any; v: string } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', category: 'TAKEAWAY_BOWL', unitPrice: '', unitCost: '', stock: '', minSupplyQty: '1', imageBase64: '' });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [o, r] = await Promise.all([getPackagingOverview(), getPackagingRequests()]);
      setOverview(o); setRequests(r);
      if (tab === 'merchants') setMstock(await getMerchantPackagingStock());
      if (tab === 'warehouse' || tab === 'deliveries') setCatalog(await getPackagingCatalog());
      if (tab === 'finance') setReport(await getPackagingReport());
    } catch (e: any) { setToast(String(e?.message ?? 'Could not load').replace(/_/g, ' ').toLowerCase()); }
  };
  useEffect(() => { setLimit(10); setQ(''); load(); /* eslint-disable-next-line */ }, [tab]);
  useEffect(() => { const t = setInterval(load, 60000); return () => clearInterval(t); /* eslint-disable-next-line */ }, [tab]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); setToast(''); await load(); } catch (e: any) { setToast(String(e?.message ?? 'Failed').replace(/_/g, ' ').toLowerCase()); } finally { setBusy(false); }
  };

  const stockOf = useMemo(() => Object.fromEntries(catalog.map(c => [c.id, c.stock])), [catalog]);
  const shortOf = (r: any) => r.items.some((i: any) => (stockOf[i.packagingProductId] ?? i.packagingProduct?.stock ?? 0) < (r.status === 'PENDING' ? i.quantity : (i.approvedQty ?? i.quantity)));
  const match = (r: any) => !q || (r.merchant?.businessName ?? '').toLowerCase().includes(q.toLowerCase()) || (r.carrierName ?? '').toLowerCase().includes(q.toLowerCase());
  const by = (s: string) => requests.filter(r => r.status === s && match(r));
  const pending = by('PENDING'), approved = by('APPROVED'), onRoad = by('OUT_FOR_DELIVERY'), received = by('RECEIVED');
  const copy = (t: string) => navigator.clipboard?.writeText(t).catch(() => undefined);

  const itemsText = (r: any) => r.items.filter((i: any) => r.status === 'PENDING' || r.status === 'REJECTED' || r.status === 'CANCELLED' || (i.approvedQty ?? i.quantity) > 0).map((i: any) => { const n = (r.status === 'PENDING' || r.status === 'REJECTED' || r.status === 'CANCELLED') ? i.quantity : (i.approvedQty ?? i.quantity); return `${i.packagingProduct.name} × ${n}${n < i.quantity ? ` (asked ${i.quantity})` : ''}`; }).join(' · ');
  const RequestCard = ({ r, children, accent }: { r: any; children?: React.ReactNode; accent?: string }) => (
    <div className={`rounded-xl border bg-white p-3 shadow-sm ${accent ?? 'border-slate-200'}`}>
      <div className="flex items-start justify-between gap-2"><p className="font-bold leading-tight">{r.merchant?.businessName}</p><span className="shrink-0 text-[11px] text-slate-400">{ago(r.createdAt)}</span></div>
      <p className="mt-1 text-xs text-slate-600">{itemsText(r)}</p>
      {r.note && <p className="mt-1 text-xs italic text-slate-500">“{r.note}”</p>}
      {children}
    </div>
  );

  const submitDispatch = () => act(async () => {
    const res = await dispatchPackaging({ requestIds: picked, carrierName: dispatchForm.carrierName, carrierPhone: dispatchForm.carrierPhone, deliveryFee: dispatchForm.deliveryFee ? Number(dispatchForm.deliveryFee) : 0 });
    setDispatched(res.dispatched); setDispatchOpen(false); setPicked([]); setDispatchForm({ carrierName: '', carrierPhone: '', deliveryFee: '' });
  });

  const o = overview;
  const filteredStock = mstock.filter(m => (!q || m.businessName.toLowerCase().includes(q.toLowerCase())) && (stockFilter === 'all' || m.lowCount > 0));
  const filteredCatalog = catalog.filter(p => (catFilter === 'ALL' || p.category === catFilter) && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
  const lowWarehouse = (p: any) => p.stock <= Math.max(10, p.minSupplyQty * 2);

  const tabs: [Tab, string, number?][] = [
    ['deliveries', 'Deliveries', (o?.requests.pending ?? 0) + (o?.requests.approved ?? 0) + (o?.requests.outForDelivery ?? 0)],
    ['merchants', 'Merchant stock', o?.merchantsNeedingRefill], ['warehouse', 'Warehouse'], ['finance', 'Finance'],
  ];

  return (
    <AdminShell>
      <div className="mx-auto max-w-7xl p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div><h1 className="text-2xl font-black text-slate-900">Packaging</h1><p className="text-sm text-slate-500">Supply to restaurants, stock on the shelf, and what it costs us.</p></div>
          <div className="relative w-full sm:w-72"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => { setQ(e.target.value); setLimit(10); }} placeholder={tab === 'warehouse' ? 'Search items…' : 'Search merchant…'} className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#00A082]" /></div>
        </div>

        {o && (
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi title="Awaiting approval" value={o.requests.pending} tone={o.requests.pending ? 'amber' : 'slate'} onClick={() => setTab('deliveries')} />
            <Kpi title="Ready to send" value={o.requests.approved} tone={o.requests.approved ? 'blue' : 'slate'} onClick={() => setTab('deliveries')} />
            <Kpi title="On the road" value={o.requests.outForDelivery} sub={o.overdueDeliveries ? `${o.overdueDeliveries} overdue` : 'all on time'} tone={o.overdueDeliveries ? 'red' : 'slate'} onClick={() => setTab('deliveries')} />
            <Kpi title="Merchants to refill" value={o.merchantsNeedingRefill} tone={o.merchantsNeedingRefill ? 'red' : 'green'} onClick={() => { setStockFilter('refill'); setTab('merchants'); }} />
            <Kpi title="Warehouse" value={`${o.warehouse.units.toLocaleString()} pcs`} sub={`${o.warehouse.lowItems.length} item${o.warehouse.lowItems.length === 1 ? '' : 's'} low · ${rwf(o.warehouse.value)}`} tone={o.warehouse.lowItems.length ? 'amber' : 'slate'} onClick={() => setTab('warehouse')} />
            <Kpi title="Delivery spend (30 d)" value={rwf(o.deliverySpend30d)} sub={o.shortDeliveries ? `${o.shortDeliveries} short deliver${o.shortDeliveries === 1 ? 'y' : 'ies'} to check` : undefined} tone={o.shortDeliveries ? 'amber' : 'slate'} onClick={() => setTab('finance')} />
          </div>
        )}

        <div className="mb-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {tabs.map(([k, l, n]) => (
            <button key={k} onClick={() => setTab(k)} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold ${tab === k ? 'bg-[#00A082] text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
              {l}{n ? <span className={`rounded-full px-1.5 text-[11px] ${tab === k ? 'bg-white/25' : 'bg-red-100 text-red-600'}`}>{n}</span> : null}
            </button>
          ))}
        </div>
        {toast && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-600">{toast}</p>}

        {/* ── Deliveries pipeline ───────────────────────────── */}
        {tab === 'deliveries' && (
          <>
            {o?.overdueDeliveries > 0 && <p className="mb-3 flex items-center gap-2 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700"><AlertTriangle size={16} /> {o.overdueDeliveries} delivery{o.overdueDeliveries > 1 ? ' has' : 'ies have'} been on the road for over {OVERDUE_H} hours — call the courier.</p>}
            <div className="grid gap-4 lg:grid-cols-4">
              <section>
                <h2 className="mb-2 flex items-center gap-2 text-sm font-black text-slate-700"><Clock size={15} /> To approve <span className="rounded-full bg-slate-100 px-2 text-xs">{pending.length}</span></h2>
                <div className="space-y-2">{pending.length === 0 && <p className="rounded-xl border border-dashed p-4 text-center text-xs text-slate-400">Nothing waiting</p>}
                  {pending.map(r => (
                    <RequestCard key={r.id} r={r} accent={shortOf(r) ? 'border-red-300' : undefined}>
                      {shortOf(r) && <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-red-600"><AlertTriangle size={12} /> Not enough in warehouse</p>}
                      <div className="mt-2 flex gap-2">
                        <button disabled={busy} onClick={() => setApprove({ r, q: Object.fromEntries(r.items.map((i: any) => [i.id, String(Math.min(i.quantity, i.packagingProduct?.stock ?? i.quantity))])), note: '' })} className="flex-1 rounded-lg bg-[#00A082] py-1.5 text-xs font-bold text-white disabled:opacity-50">Review &amp; approve</button>
                        <button disabled={busy} onClick={() => { const n = prompt('Reason for declining (shown to the restaurant)') || undefined; act(() => decidePackagingRequest(r.id, false, n)); }} className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600">Decline</button>
                      </div>
                    </RequestCard>
                  ))}</div>
              </section>

              <section>
                <h2 className="mb-2 flex items-center gap-2 text-sm font-black text-slate-700"><Package size={15} /> Ready to send <span className="rounded-full bg-slate-100 px-2 text-xs">{approved.length}</span></h2>
                <div className="space-y-2">{approved.length === 0 && <p className="rounded-xl border border-dashed p-4 text-center text-xs text-slate-400">Approve a request to prepare it</p>}
                  {approved.map(r => (
                    <label key={r.id} className="block cursor-pointer">
                      <RequestCard r={r} accent={picked.includes(r.id) ? 'border-[#00A082] ring-2 ring-[#00A082]/30' : shortOf(r) ? 'border-red-300' : undefined}>
                        <div className="mt-2 flex items-center gap-2 text-xs font-bold text-slate-600">
                          <input type="checkbox" checked={picked.includes(r.id)} onChange={e => setPicked(p => e.target.checked ? [...p, r.id] : p.filter(x => x !== r.id))} /> Send on this trip
                          {shortOf(r) && <span className="ml-auto text-red-600">Short in warehouse</span>}
                        </div>
                      </RequestCard>
                    </label>
                  ))}</div>
              </section>

              <section>
                <h2 className="mb-2 flex items-center gap-2 text-sm font-black text-slate-700"><Truck size={15} /> On the road <span className="rounded-full bg-slate-100 px-2 text-xs">{onRoad.length}</span></h2>
                <div className="space-y-2">{onRoad.length === 0 && <p className="rounded-xl border border-dashed p-4 text-center text-xs text-slate-400">No deliveries out</p>}
                  {onRoad.map(r => {
                    const late = hoursSince(r.dispatchedAt) > OVERDUE_H;
                    return (
                      <RequestCard key={r.id} r={r} accent={late ? 'border-red-400' : 'border-amber-300'}>
                        <p className="mt-2 text-xs"><b>{r.carrierName}</b> · left {ago(r.dispatchedAt)}{late && <span className="ml-1 font-bold text-red-600">· overdue</span>}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                          <a href={`tel:${r.carrierPhone}`} className="flex items-center gap-1 font-bold text-[#00866f]"><Phone size={12} /> {r.carrierPhone}</a>
                          <button onClick={() => copy(r.handoverCode)} className="flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-black tracking-widest" title="Handover code — the courier gives this to the merchant">{r.handoverCode} <Copy size={11} /></button>
                        </div>
                        {r.codeAttempts >= 5 && <p className="mt-1 text-[11px] font-bold text-red-600">Merchant locked out after wrong codes</p>}
                        <button disabled={busy} onClick={() => { if (confirm('Courier could not deliver? The boxes go back to the warehouse and the request is reopened.')) act(() => recallPackaging(r.id)); }} className="mt-2 text-[11px] font-bold text-red-600">Recall</button>
                      </RequestCard>
                    );
                  })}</div>
              </section>

              <section>
                <h2 className="mb-2 flex items-center gap-2 text-sm font-black text-slate-700"><Check size={15} /> Received <span className="rounded-full bg-slate-100 px-2 text-xs">{received.length}</span></h2>
                <div className="space-y-2">{received.length === 0 && <p className="rounded-xl border border-dashed p-4 text-center text-xs text-slate-400">Nothing received yet</p>}
                  {received.slice(0, limit).map(r => (
                    <RequestCard key={r.id} r={r} accent={r.shortfall ? 'border-amber-400' : 'border-green-200'}>
                      <p className="mt-1 text-[11px] text-slate-500">Confirmed {ago(r.receivedAt)}{r.carrierName ? ` · by ${r.carrierName}` : ''}</p>
                      {r.shortfall && <p className="mt-1 text-[11px] font-bold text-amber-700">Short: {r.items.filter((i: any) => i.receivedQty != null && i.receivedQty < i.quantity).map((i: any) => `${i.packagingProduct.name} ${i.receivedQty}/${i.quantity}`).join(', ')}{r.receivedNote ? ` — “${r.receivedNote}”` : ''}</p>}
                    </RequestCard>
                  ))}
                  {received.length > limit && <button onClick={() => setLimit(l => l + 10)} className="w-full rounded-lg bg-white py-2 text-xs font-bold text-slate-600">Show more</button>}</div>
              </section>
            </div>

            {picked.length > 0 && (
              <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-center gap-3 border-t bg-white p-3 shadow-[0_-4px_20px_rgba(0,0,0,.08)]">
                <span className="text-sm font-bold">{picked.length} request{picked.length > 1 ? 's' : ''} selected</span>
                <button onClick={() => setPicked([])} className="text-xs font-bold text-slate-500">Clear</button>
                <button onClick={() => setDispatchOpen(true)} className="flex items-center gap-2 rounded-xl bg-[#00A082] px-5 py-2 text-sm font-black text-white"><Truck size={16} /> Send out for delivery</button>
              </div>
            )}
          </>
        )}

        {/* ── Merchant stock ───────────────────────────── */}
        {tab === 'merchants' && (
          <>
            <div className="mb-3 flex gap-2">
              {([['all', 'All merchants'], ['refill', 'Needs refill']] as const).map(([k, l]) => <button key={k} onClick={() => setStockFilter(k)} className={`rounded-full px-3 py-1 text-xs font-bold ${stockFilter === k ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}>{l}</button>)}
              <span className="ml-auto text-xs text-slate-400">{filteredStock.length} merchant{filteredStock.length === 1 ? '' : 's'}</span>
            </div>
            <div className="space-y-3">
              {filteredStock.length === 0 && <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-400">{stockFilter === 'refill' ? 'Nobody needs a refill right now.' : 'No restaurant uses Zana packaging yet.'}</p>}
              {filteredStock.slice(0, limit).map(m => (
                <div key={m.merchantId} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center justify-between"><p className="font-black">{m.businessName}{m.branch ? <span className="font-medium text-slate-500"> · {m.branch}</span> : null}</p>
                    <div className="flex items-center gap-2">
                    <button onClick={() => setCap({ m, v: String(m.maxHold) })} className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${m.customMaxHold ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`} title="Most boxes of each kind this store can hold">Holds up to {m.maxHold} each ✎</button>
                    {m.lowCount > 0 ? <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-600">{m.lowCount} need refill</span> : <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-bold text-green-700">Stocked</span>}
                  </div></div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {m.rows.map((r: any) => {
                      const pct = r.received > 0 ? Math.max(0, Math.min(100, Math.round((r.left / r.received) * 100))) : 0;
                      return (
                        <div key={r.packagingProductId} className="rounded-xl bg-slate-50 p-3">
                          <div className="flex items-center justify-between"><p className="text-sm font-bold">{r.name}</p><p className={`text-sm font-black ${r.out ? 'text-red-600' : r.low ? 'text-amber-600' : 'text-green-700'}`}>{r.left}{r.out ? ' · OUT' : r.low ? ' · LOW' : ''}</p></div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full ${r.out ? 'bg-red-500' : r.low ? 'bg-amber-500' : 'bg-green-500'}`} style={{ width: `${pct}%` }} /></div>
                          <p className="mt-1 text-[11px] text-slate-500">Received {r.received} · Used {r.used}{r.inTransit ? ` · ${r.inTransit} on the way` : ''}</p>
                          <p className="truncate text-[11px] text-slate-400">{r.attachedTo.join(', ') || 'Not attached to a dish'}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              {filteredStock.length > limit && <button onClick={() => setLimit(l => l + 10)} className="w-full rounded-xl bg-white py-2.5 text-sm font-bold text-slate-600">Show more merchants</button>}
            </div>
          </>
        )}

        {/* ── Warehouse ───────────────────────────── */}
        {tab === 'warehouse' && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {['ALL', ...CATS].map(c => <button key={c} onClick={() => setCatFilter(c)} className={`rounded-full px-3 py-1 text-xs font-bold ${catFilter === c ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}>{c === 'ALL' ? 'All' : label(c)}</button>)}
              <button onClick={() => setAddOpen(v => !v)} className="ml-auto flex items-center gap-1 rounded-xl bg-[#00A082] px-4 py-2 text-sm font-bold text-white"><Plus size={15} /> New item</button>
            </div>
            {addOpen && (
              <div className="mb-4 grid gap-2 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-6">
                <input placeholder="Name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="rounded-lg border p-2 sm:col-span-2" />
                <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className="rounded-lg border p-2">{CATS.map(c => <option key={c} value={c}>{label(c)}</option>)}</select>
                <input placeholder="Sell price" inputMode="numeric" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value.replace(/\D/g, '') })} className="rounded-lg border p-2" />
                <input placeholder="Cost" inputMode="numeric" value={form.unitCost} onChange={e => setForm({ ...form, unitCost: e.target.value.replace(/\D/g, '') })} className="rounded-lg border p-2" />
                <input placeholder="Opening stock" inputMode="numeric" value={form.stock} onChange={e => setForm({ ...form, stock: e.target.value.replace(/\D/g, '') })} className="rounded-lg border p-2" />
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed p-2 text-xs text-slate-500 sm:col-span-5">
                  {form.imageBase64 ? <img src={form.imageBase64} alt="" className="h-12 w-12 rounded object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded bg-slate-100">+</span>}
                  <span>{form.imageBase64 ? 'Change picture' : 'Add a small picture'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (f) setForm({ ...form, imageBase64: await compressImage(f, 360) }); }} />
                </label>
                <button disabled={busy || !form.name || !form.unitPrice} onClick={() => act(async () => { await createPackagingProduct({ ...form, unitPrice: Number(form.unitPrice), unitCost: Number(form.unitCost || 0), stock: Number(form.stock || 0), minSupplyQty: Number(form.minSupplyQty || 1) }); setForm({ name: '', category: 'TAKEAWAY_BOWL', unitPrice: '', unitCost: '', stock: '', minSupplyQty: '1', imageBase64: '' }); setAddOpen(false); })} className="rounded-lg bg-[#00A082] p-2 font-bold text-white disabled:opacity-50">Add</button>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filteredCatalog.length === 0 && <p className="col-span-full rounded-xl bg-white p-6 text-center text-sm text-slate-400">No items found.</p>}
              {filteredCatalog.map(p => (
                <div key={p.id} className={`rounded-2xl border bg-white p-4 shadow-sm ${lowWarehouse(p) ? 'border-amber-300' : 'border-slate-200'} ${p.active ? '' : 'opacity-60'}`}>
                  <div className="flex items-center gap-3">
                    {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-14 w-14 rounded-xl object-cover" /> : <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-slate-100 text-slate-300"><Warehouse size={22} /></span>}
                    <div className="min-w-0 flex-1"><p className="truncate font-black">{p.name}</p><p className="text-xs text-slate-500">{label(p.category)}{p.active ? '' : ' · inactive'}</p></div>
                    <div className="text-right"><p className={`text-xl font-black ${lowWarehouse(p) ? 'text-amber-600' : 'text-slate-900'}`}>{p.stock}</p><p className="text-[10px] font-bold text-slate-400">IN STOCK</p></div>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">Sells {rwf(p.unitPrice)} · costs {rwf(p.unitCost)} · margin {rwf(p.unitPrice - p.unitCost)} · min order {p.minSupplyQty}</p>
                  <div className="mt-3 flex gap-2">
                    <button onClick={() => setEdit({ p, add: '', unitPrice: String(p.unitPrice), unitCost: String(p.unitCost), minSupplyQty: String(p.minSupplyQty) })} className="flex-1 rounded-lg bg-slate-100 py-1.5 text-xs font-bold text-slate-700">Restock / edit</button>
                    <label className="cursor-pointer rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">Picture<input type="file" accept="image/*" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (f) act(async () => updatePackagingProduct(p.id, { imageBase64: await compressImage(f, 360) })); }} /></label>
                    <button onClick={() => act(() => updatePackagingProduct(p.id, { active: !p.active }))} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-red-600">{p.active ? 'Hide' : 'Show'}</button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* ── Finance ───────────────────────────── */}
        {tab === 'finance' && report && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Kpi title="Packaging revenue (restaurants)" value={rwf(report.zanaPackaging.revenue)} sub={`Cost ${rwf(report.zanaPackaging.cost)} · Margin ${rwf(report.zanaPackaging.margin)}`} tone="green" />
            <Kpi title="Retail packaging (paid to retailers)" value={rwf(report.merchantPackaging.revenue)} />
            <Kpi title="Stock bought (restocks)" value={rwf(report.procurementSpend)} />
            <Kpi title="Supply delivery cost (moto fares)" value={rwf(report.supplyDeliveryCost ?? 0)} sub="Also recorded under Expenses → Packaging delivery" tone="amber" />
            <Kpi title="Net after delivery" value={rwf(report.zanaPackaging.margin - (report.supplyDeliveryCost ?? 0))} sub="Margin minus moto fares" />
            <Kpi title={`Paid orders: ${report.orders.count}`} value={rwf(report.orders.total)} sub={`Delivery ${rwf(report.orders.delivery)} · Packaging ${rwf(report.orders.packaging)}`} />
          </div>
        )}
      </div>


      {approve && (
        <Modal title={`Approve — ${approve.r.merchant?.businessName}`} onClose={() => setApprove(null)}>
          <p className="mb-3 text-sm text-slate-600">Set how many of each box to send. Anything you don’t approve is dropped — the merchant can ask again later.</p>
          <div className="space-y-2">
            {approve.r.items.map((i: any) => {
              const stock = i.packagingProduct?.stock ?? 0; const v = Number(approve.q[i.id] || 0);
              return (
                <div key={i.id} className="rounded-xl bg-slate-50 p-3">
                  <div className="flex items-center justify-between"><p className="text-sm font-bold">{i.packagingProduct.name}</p>
                    <input inputMode="numeric" value={approve.q[i.id] ?? ''} onChange={e => setApprove({ ...approve, q: { ...approve.q, [i.id]: e.target.value.replace(/\D/g, '') } })} className="w-20 rounded-lg border bg-white p-2 text-right font-black" /></div>
                  <p className="mt-1 text-xs text-slate-500">Asked {i.quantity} · warehouse has {stock}{v > stock ? <b className="ml-1 text-red-600">— more than in stock</b> : null}{v > i.quantity ? <b className="ml-1 text-red-600">— more than asked</b> : null}</p>
                </div>
              );
            })}
          </div>
          <input placeholder="Note to the merchant (optional)" value={approve.note} onChange={e => setApprove({ ...approve, note: e.target.value })} className="mt-3 w-full rounded-lg border p-2.5 text-sm" />
          <button disabled={busy || approve.r.items.every((i: any) => !Number(approve.q[i.id])) || approve.r.items.some((i: any) => Number(approve.q[i.id] || 0) > i.quantity)} onClick={() => act(async () => { await decidePackagingRequest(approve.r.id, true, approve.note || undefined, Object.fromEntries(approve.r.items.map((i: any) => [i.id, Number(approve.q[i.id] || 0)]))); setApprove(null); })} className="mt-3 w-full rounded-xl bg-[#00A082] py-2.5 font-black text-white disabled:opacity-50">Approve</button>
        </Modal>
      )}

      {cap && (
        <Modal title={`Storage limit — ${cap.m.businessName}`} onClose={() => setCap(null)}>
          <p className="mb-3 text-sm text-slate-600">The most boxes of <b>each kind</b> this store can hold (stock + on the way + requested). The standard limit for every store is 50. Raise it for bigger stores.</p>
          <input inputMode="numeric" value={cap.v} onChange={e => setCap({ ...cap, v: e.target.value.replace(/\D/g, '') })} className="w-full rounded-lg border p-3 text-center text-2xl font-black" />
          <div className="mt-3 flex gap-2">
            <button onClick={() => act(async () => { await setPackagingCapacity(cap.m.merchantId, null); setCap(null); })} className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-bold text-slate-600">Back to 50</button>
            <button disabled={busy || !Number(cap.v)} onClick={() => act(async () => { await setPackagingCapacity(cap.m.merchantId, Number(cap.v)); setCap(null); })} className="flex-1 rounded-xl bg-[#00A082] py-2.5 font-black text-white disabled:opacity-50">Save limit</button>
          </div>
        </Modal>
      )}

      {dispatchOpen && (
        <Modal title="Send out for delivery" onClose={() => setDispatchOpen(false)}>
          <p className="mb-3 text-sm text-slate-600">{picked.length} request{picked.length > 1 ? 's' : ''} on one trip: {requests.filter(r => picked.includes(r.id)).map(r => r.merchant?.businessName).join(', ')}.</p>
          <div className="space-y-2">
            <input placeholder="Who is carrying it? (name)" value={dispatchForm.carrierName} onChange={e => setDispatchForm({ ...dispatchForm, carrierName: e.target.value })} className="w-full rounded-lg border p-2.5" />
            <input placeholder="Their phone number" inputMode="tel" value={dispatchForm.carrierPhone} onChange={e => setDispatchForm({ ...dispatchForm, carrierPhone: e.target.value })} className="w-full rounded-lg border p-2.5" />
            <input placeholder="Moto fare for the trip (RWF, optional)" inputMode="numeric" value={dispatchForm.deliveryFee} onChange={e => setDispatchForm({ ...dispatchForm, deliveryFee: e.target.value.replace(/\D/g, '') })} className="w-full rounded-lg border p-2.5" />
          </div>
          <p className="mt-2 text-xs text-slate-500">The boxes leave the warehouse now. The merchant is credited only when they confirm receipt with the handover code. The fare is recorded as an expense.</p>
          <button disabled={busy || dispatchForm.carrierName.trim().length < 2 || dispatchForm.carrierPhone.replace(/\D/g, '').length < 7} onClick={submitDispatch} className="mt-3 w-full rounded-xl bg-[#00A082] py-2.5 font-black text-white disabled:opacity-50">Send out</button>
        </Modal>
      )}

      {dispatched && (
        <Modal title="On its way — give these codes to the courier" onClose={() => setDispatched(null)}>
          <p className="mb-3 text-sm text-slate-600">Each merchant types their own 4-digit code when the boxes arrive. Don’t share a code with anyone but the courier.</p>
          <ul className="space-y-2">{dispatched.map(d => (
            <li key={d.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-3"><span className="font-bold">{d.business}</span>
              <button onClick={() => copy(d.handoverCode)} className="flex items-center gap-2 rounded-lg bg-white px-3 py-1 text-xl font-black tracking-[0.3em] shadow-sm">{d.handoverCode}<Copy size={14} /></button></li>
          ))}</ul>
          <button onClick={() => setDispatched(null)} className="mt-3 w-full rounded-xl bg-slate-900 py-2.5 font-bold text-white">Done</button>
        </Modal>
      )}

      {edit && (
        <Modal title={edit.p.name} onClose={() => setEdit(null)}>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <label className="col-span-2">Add stock to the warehouse<input inputMode="numeric" placeholder="0" value={edit.add} onChange={e => setEdit({ ...edit, add: e.target.value.replace(/\D/g, '') })} className="mt-1 w-full rounded-lg border p-2.5" /></label>
            <label>Sell price (RWF)<input inputMode="numeric" value={edit.unitPrice} onChange={e => setEdit({ ...edit, unitPrice: e.target.value.replace(/\D/g, '') })} className="mt-1 w-full rounded-lg border p-2.5" /></label>
            <label>Cost per unit (RWF)<input inputMode="numeric" value={edit.unitCost} onChange={e => setEdit({ ...edit, unitCost: e.target.value.replace(/\D/g, '') })} className="mt-1 w-full rounded-lg border p-2.5" /></label>
            <label className="col-span-2">Minimum supply per request<input inputMode="numeric" value={edit.minSupplyQty} onChange={e => setEdit({ ...edit, minSupplyQty: e.target.value.replace(/\D/g, '') })} className="mt-1 w-full rounded-lg border p-2.5" /></label>
          </div>
          <p className="mt-2 text-xs text-slate-500">A new sell price applies to new orders only.</p>
          <button disabled={busy} onClick={() => act(async () => {
            const p = edit.p; const add = Number(edit.add || 0);
            await updatePackagingProduct(p.id, { unitPrice: Number(edit.unitPrice), minSupplyQty: Math.max(1, Number(edit.minSupplyQty || 1)) });
            if (add > 0) await restockPackaging(p.id, add, Number(edit.unitCost || 0));
            else if (Number(edit.unitCost) !== p.unitCost) await updatePackagingProduct(p.id, { unitCost: Number(edit.unitCost) });
            setEdit(null);
          })} className="mt-3 w-full rounded-xl bg-[#00A082] py-2.5 font-black text-white disabled:opacity-50">Save</button>
        </Modal>
      )}
    </AdminShell>
  );
}
