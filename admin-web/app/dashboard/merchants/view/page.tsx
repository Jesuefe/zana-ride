'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { ArrowLeft, Phone, MessageCircle, BellRing, XCircle, Clock, Star, MapPin } from 'lucide-react';
import AdminShell from '../../../../components/AdminShell';
import ProductUploader from '../../../../components/ProductUploader';
import ProductEditor from '../../../../components/ProductEditor';
import ProductContainers from '../../../../components/ProductContainers';
import { getMerchantWorkspace, adminCancelOrder, adminNudgeOrder, reviewProduct, deleteProduct, getMerchantContainers, type MerchantContainers } from '../../../../lib/api/admin';

const rwf = (n: number) => `${Number(n || 0).toLocaleString()} RWF`;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const STATUS: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-700', CONFIRMED: 'bg-blue-100 text-blue-700', PREPARING: 'bg-blue-100 text-blue-700',
  READY_FOR_PICKUP: 'bg-purple-100 text-purple-700', OUT_FOR_DELIVERY: 'bg-blue-100 text-blue-700',
  DELIVERED: 'bg-green-100 text-green-700', CANCELLED: 'bg-gray-100 text-gray-600',
};
const WAIT_MINUTES = 5; // an unconfirmed order older than this is flagged

const age = (iso: string, now: number) => {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
};
const tel = (p?: string | null) => (p ? `tel:${p.replace(/[^+\d]/g, '')}` : undefined);
const wa = (p?: string | null) => (p ? `https://wa.me/${p.replace(/\D/g, '')}` : undefined);

function Content() {
  const id = useSearchParams().get('id') || '';
  const router = useRouter();
  const [d, setD] = useState<any>(null);
  const [tab, setTab] = useState<'orders' | 'menu' | 'packaging' | 'store'>('orders');
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<any>(null);
  const [containers, setContainers] = useState<MerchantContainers | null>(null);
  const loadContainers = useCallback(async () => {
    try { setContainers(await getMerchantContainers(id)); } catch { /* the menu still works without it */ }
  }, [id]);
  useEffect(() => { loadContainers(); }, [loadContainers]);

  const load = useCallback(async () => {
    try { setD(await getMerchantWorkspace(id)); } catch (e: any) { setToast(e?.message ?? 'Could not load merchant.'); }
  }, [id]);
  useEffect(() => { load(); const t = setInterval(() => { setNow(Date.now()); load(); }, 30000); return () => clearInterval(t); }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); setToast(ok); await load(); } catch (e: any) { setToast(String(e?.message ?? 'Failed').replace(/_/g, ' ').toLowerCase()); }
    setBusy(null); setTimeout(() => setToast(''), 4000);
  };

  if (!d) return <AdminShell><p className="p-10 text-center text-slate-500">{toast || 'Loading merchant…'}</p></AdminShell>;
  const m = d.merchant;
  const waiting = (d.orders as any[]).filter(o => o.status === 'PENDING' && now - new Date(o.createdAt).getTime() > WAIT_MINUTES * 60000);

  const cancel = (o: any) => {
    const reason = prompt(`Cancel ${o.customer?.firstName ?? 'this'} order and refund the customer? Reason (shown to the customer):`, 'The shop could not confirm in time');
    if (reason && reason.trim().length >= 3) act('c' + o.id, () => adminCancelOrder(o.id, reason.trim()), 'Order cancelled and refunded.');
  };

  return (
    <AdminShell>
      <div className="mx-auto max-w-5xl p-4">
        {toast && <div className="fixed right-4 top-4 z-50 rounded-xl bg-gray-900 px-4 py-3 text-sm font-semibold text-white shadow-lg">{toast}</div>}
        <button onClick={() => router.push('/dashboard/merchants')} className="mb-3 flex items-center gap-1 text-sm font-semibold text-slate-500"><ArrowLeft size={15} /> Merchants</button>

        <section className="mb-4 rounded-2xl bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-4">
            {m.logoUrl ? <img src={m.logoUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" /> : <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-xl font-black text-slate-400">{m.businessName?.[0]}</div>}
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-black text-slate-900">{m.businessName}{m.branch ? ` · ${m.branch}` : ''}</h1>
              <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] font-bold">
                <span className="rounded-full bg-slate-100 px-2 py-0.5">{m.status}</span>
                <span className={`rounded-full px-2 py-0.5 ${m.isOpenNow ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{m.isOpenNow ? 'Open now' : 'Closed now'}</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5">{m.merchantType === 'RETAIL_STORE' ? 'Retail store' : 'Restaurant'}</span>
                {m.featured && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">Featured (by rating)</span>}
              </div>
              <p className="mt-1.5 text-sm text-slate-600">{m.owner?.name} · {m.owner?.phone}</p>
            </div>
            <div className="flex gap-2">
              {tel(m.owner?.phone) && <a href={tel(m.owner.phone)} className="flex items-center gap-1.5 rounded-xl bg-[#00A082] px-4 py-2.5 text-sm font-bold text-white"><Phone size={15} /> Call</a>}
              {wa(m.whatsappPhone || m.owner?.phone) && <a href={wa(m.whatsappPhone || m.owner?.phone)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-700"><MessageCircle size={15} /> WhatsApp</a>}
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Rating', d.rating.count ? `${Number(d.rating.average).toFixed(1)} ★ (${d.rating.count})` : 'No ratings'],
              ['Orders (30d)', Object.values(d.stats30d.byStatus as Record<string, number>).reduce((a, b) => a + b, 0)],
              ['Sales delivered (30d)', rwf(d.stats30d.revenue)],
              ['Wallet balance', rwf(m.walletBalance)],
            ].map(([k, v]) => <div key={String(k)} className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">{k}</p><p className="text-sm font-black text-slate-900">{v}</p></div>)}
          </div>
        </section>

        {waiting.length > 0 && (
          <section className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4">
            <p className="flex items-center gap-2 text-sm font-black text-red-700"><Clock size={16} /> {waiting.length} order{waiting.length > 1 ? 's' : ''} waiting for confirmation for more than {WAIT_MINUTES} minutes</p>
            <p className="mt-1 text-xs text-red-600">Call the merchant, send a reminder to their app, or cancel and refund the customer below.</p>
          </section>
        )}

        <div className="mb-3 flex gap-2">
          {([['orders', 'Orders'], ['menu', `Menu (${d.products.length})`], ['packaging', `Packaging${d.packaging?.lowCount ? ` • ${d.packaging.lowCount} low` : ''}`], ['store', 'Storefront']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 text-sm font-bold ${tab === k ? 'bg-[#00A082] text-white' : 'bg-white text-slate-600'}`}>{l}</button>
          ))}
        </div>

        {tab === 'orders' && (
          <div className="space-y-3">
            {d.orders.length === 0 && <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-400">No orders yet.</p>}
            {d.orders.map((o: any) => {
              const stuck = o.status === 'PENDING' && now - new Date(o.createdAt).getTime() > WAIT_MINUTES * 60000;
              const open = ['PENDING', 'CONFIRMED'].includes(o.status);
              return (
                <div key={o.id} className={`rounded-xl bg-white p-4 shadow-sm ${stuck ? 'ring-2 ring-red-300' : ''}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS[o.status] ?? ''}`}>{o.status}</span>
                      <span className="text-xs text-slate-500">{new Date(o.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kigali' })}</span>
                      {o.status === 'PENDING' && <span className={`text-xs font-bold ${stuck ? 'text-red-600' : 'text-amber-600'}`}>waiting {age(o.createdAt, now)}</span>}
                    </div>
                    <b className="text-sm">{rwf(o.total)}</b>
                  </div>
                  <p className="mt-1.5 text-sm text-slate-700">{o.items.map((i: any) => `${i.product?.name} ×${i.quantity}${i.spiceLevel ? ` (🌶 ${String(i.spiceLevel).replace('_', ' ').toLowerCase()})` : ''}`).join(', ')}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{o.customer?.firstName} {o.customer?.lastName} · {o.paid ? 'Paid' : 'Unpaid'} · {o.paymentMethod}{o.cancelReason ? ` · Cancelled (${o.cancelledBy}): ${o.cancelReason}` : ''}</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {open && tel(m.owner?.phone) && <a href={tel(m.owner.phone)} className="flex items-center gap-1 rounded-lg bg-[#00A082] px-3 py-1.5 text-xs font-bold text-white"><Phone size={13} /> Call merchant</a>}
                    {o.status === 'PENDING' && <button disabled={busy === 'n' + o.id} onClick={() => act('n' + o.id, () => adminNudgeOrder(o.id), 'Reminder sent to the merchant app.')} className="flex items-center gap-1 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700"><BellRing size={13} /> Send reminder</button>}
                    {tel(o.customer?.phone) && open && <a href={tel(o.customer.phone)} className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700"><Phone size={13} /> Call customer</a>}
                    {open && <button disabled={busy === 'c' + o.id} onClick={() => cancel(o)} className="flex items-center gap-1 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600"><XCircle size={13} /> Cancel & refund</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Kept mounted so half-typed rows survive switching tabs. */}
        <div className={tab === 'menu' ? '' : 'hidden'}>
          <ProductUploader merchantId={id} existingNames={d.products.map((p: any) => p.name)} catalog={containers?.catalog ?? []} onSaved={() => { load(); loadContainers(); }} />
        </div>
        {editing && <ProductEditor merchantId={id} product={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}

        {tab === 'menu' && (
          <div className="space-y-2">
            {d.products.map((p: any) => (
              <div key={p.id} className="rounded-xl bg-white p-3 shadow-sm">
              <div className="flex items-center gap-3">
                {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <div className="h-12 w-12 rounded-lg bg-slate-100" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{p.name}{p.spiceLevels ? ' 🌶' : ''}</p>
                  <p className="text-xs text-slate-500">{rwf(p.price)} · stock {p.stock} · {p.available ? 'Available' : 'Hidden'} · {p.status}</p>
                </div>
                {p.status === 'PENDING' && <>
                  <button onClick={() => act('a' + p.id, () => reviewProduct(p.id, 'APPROVED'), 'Product approved.')} className="rounded-lg bg-[#00A082] px-3 py-1.5 text-xs font-bold text-white">Approve</button>
                  <button onClick={() => { const n = prompt('Reason for rejecting?') || undefined; act('r' + p.id, () => reviewProduct(p.id, 'REJECTED', n), 'Product rejected.'); }} className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600">Reject</button>
                </>}
                <button onClick={() => setEditing(p)} className="text-xs font-bold text-slate-600">Edit</button>
                <button onClick={() => { if (confirm(`Delete ${p.name}?`)) act('d' + p.id, () => deleteProduct(p.id), 'Product deleted.'); }} className="text-xs font-bold text-red-500">Delete</button>
              </div>
              {containers && <ProductContainers merchantId={id} productId={p.id} data={containers} onChanged={loadContainers} />}
              </div>
            ))}
            {d.products.length === 0 && <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-400">No products.</p>}
          </div>
        )}

        {tab === 'packaging' && (
          <div className="rounded-xl bg-white p-4 shadow-sm">
            {!d.packaging?.rows?.length ? <p className="text-sm text-slate-400">No packaging attached to this merchant's dishes yet.</p> : (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th>Box</th><th>Attached to</th><th className="text-right">Received</th><th className="text-right">Used</th><th className="text-right">Left</th></tr></thead>
                <tbody>{d.packaging.rows.map((r: any) => (
                  <tr key={r.packagingProductId} className="border-t align-top">
                    <td className="py-1.5 font-semibold">{r.name}</td>
                    <td className="text-xs text-slate-500">{r.attachedTo.join(', ') || '—'}</td>
                    <td className="text-right">{r.received}</td><td className="text-right">{r.used}</td>
                    <td className={`text-right font-black ${r.out ? 'text-red-600' : r.low ? 'text-amber-600' : 'text-green-700'}`}>{r.left}{r.out ? ' · OUT' : r.low ? ' · LOW' : ''}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            <a href="/dashboard/packaging" className="mt-3 inline-block text-xs font-bold text-[#00A082]">Manage supply requests →</a>
          </div>
        )}

        {tab === 'store' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-white p-4 shadow-sm">
              <h3 className="mb-2 text-sm font-black">Opening hours</h3>
              {m.openingHours ? DAYS.map((n, i) => { const h = m.openingHours[String(i)]; return <p key={n} className="flex justify-between text-sm"><span>{n}</span><span className="text-slate-600">{h ? `${h.open} – ${h.close}` : 'Closed'}</span></p>; }) : <p className="text-sm text-slate-500">Always open (no hours set).</p>}
              <p className="mt-2 text-xs text-slate-500">Manual switch: {m.isOpen ? 'Open' : 'Closed'}</p>
            </div>
            <div className="rounded-xl bg-white p-4 shadow-sm">
              <h3 className="mb-2 text-sm font-black">Location & timing</h3>
              <p className="flex items-start gap-1.5 text-sm"><MapPin size={14} className="mt-0.5 shrink-0" /> {m.businessAddress || 'No address set'}</p>
              <p className="mt-1 text-xs text-slate-500">Location: {m.locationStatus}{m.businessLat != null ? ` (${m.businessLat.toFixed(4)}, ${m.businessLng.toFixed(4)})` : ''}</p>
              <p className="mt-2 text-sm">Preparation {m.prepMinutes ?? '—'} min · Delivery {m.deliveryMinutes ?? '—'} min</p>
              <p className="mt-1 flex items-center gap-1 text-sm"><Star size={14} className="text-amber-400" /> {d.rating.count ? `${Number(d.rating.average).toFixed(1)} from ${d.rating.count} reviews` : 'No ratings yet'}</p>
              {m.coverUrl && <img src={m.coverUrl} alt="" className="mt-3 h-28 w-full rounded-lg object-cover" />}
            </div>
          </div>
        )}
      </div>
    </AdminShell>
  );
}

export default function MerchantWorkspacePage() {
  return <Suspense fallback={<div className="p-10 text-center">Loading…</div>}><Content /></Suspense>;
}
