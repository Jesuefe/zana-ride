'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Box, Check, Minus, Phone, Plus, Truck } from 'lucide-react';
import Topbar from '../../components/Topbar';
import {
  PackagingOverview, PackagingCatalogItem, fetchPackaging, fetchPackagingCatalog,
  requestPackagingSupply, cancelPackagingRequest, receivePackagingSupply,
} from '../../lib/api/merchant';

const rwf = (n: number) => `${n.toLocaleString()} RWF`;
const sentQty = (i: { quantity: number; approvedQty?: number | null }) => i.approvedQty ?? i.quantity;
const Thumb = ({ url, size = 48 }: { url?: string | null; size?: number }) => url
  ? <img src={url} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-xl object-cover" />
  : <span style={{ width: size, height: size }} className="flex shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-300"><Box size={size / 2} /></span>;

const STATUS: Record<string, [string, string]> = {
  PENDING: ['Waiting for Zana', 'bg-gray-100 text-gray-600'], APPROVED: ['Approved — being prepared', 'bg-blue-50 text-blue-700'],
  OUT_FOR_DELIVERY: ['On the way', 'bg-amber-50 text-amber-700'], RECEIVED: ['Received', 'bg-green-50 text-green-700'],
  FULFILLED: ['Delivered', 'bg-green-50 text-green-700'], REJECTED: ['Declined', 'bg-red-50 text-red-600'], CANCELLED: ['Cancelled', 'bg-gray-100 text-gray-500'],
};

function Section({ title, hint, children, badge }: { title: string; hint?: string; children: React.ReactNode; badge?: React.ReactNode }) {
  return (
    <section className="mb-5">
      <div className="mb-2 flex items-center justify-between px-1"><div><h2 className="text-base font-black text-gray-900">{title}</h2>{hint && <p className="text-xs text-gray-500">{hint}</p>}</div>{badge}</div>
      {children}
    </section>
  );
}

export default function PackagingPage() {
  const [data, setData] = useState<PackagingOverview | null>(null);
  const [catalog, setCatalog] = useState<PackagingCatalogItem[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [recv, setRecv] = useState<{ id: string; code: string; counts: Record<string, string>; note: string } | null>(null);
  const [showAll, setShowAll] = useState(false);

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

  if (!data) return <div className="px-4 pb-24"><Topbar title="Packaging" />{error ? <p className="text-sm text-red-600">{error}</p> : <p className="text-sm text-gray-400">Loading…</p>}</div>;
  const restaurant = data.merchantType === 'RESTAURANT';

  // ── Retail stores bring their own packaging: nothing to order, just a read-only summary.
  if (!restaurant) {
    const mine = data.rules.filter(r => r.enabled);
    return (
      <div className="px-4 pb-24">
        <Topbar title="Packaging" />
        <div className="mb-4 rounded-2xl bg-white p-5 shadow-sm">
          <div className="mb-1 flex items-center gap-2"><Box size={18} className="text-zana-primary" /><h2 className="text-sm font-bold text-gray-900">You supply your own packaging</h2></div>
          <p className="text-xs text-gray-500">Set the packaging charge for each item when you add or edit it in your Menu. Customers see it as a separate line at checkout and it is paid to you.</p>
          <Link href="/products" className="mt-3 inline-block rounded-lg bg-zana-primary px-4 py-2 text-sm font-bold text-white">Go to Menu</Link>
        </div>
        {mine.length > 0 && (
          <ul className="space-y-2">{mine.map(r => (
            <li key={r.id} className="flex items-center justify-between rounded-xl bg-white p-3 text-sm shadow-sm"><span className="font-semibold">{r.product?.name ?? 'Every order'}</span><span className="text-gray-500">{r.customName} · {rwf(r.customUnitPrice ?? 0)}</span></li>
          ))}</ul>
        )}
      </div>
    );
  }

  const rows = data.position?.rows ?? [];
  const lowRows = rows.filter(r => r.low || r.out);
  const onTheWay = data.requests.filter(r => r.status === 'OUT_FOR_DELIVERY');
  const history = data.requests.filter(r => r.status !== 'OUT_FOR_DELIVERY');
  const picked = Object.entries(qty).filter(([, v]) => v > 0);
  const sendRequest = () => run(async () => { await requestPackagingSupply(picked.map(([packagingProductId, quantity]) => ({ packagingProductId, quantity }))); setQty({}); });

  return (
    <div className="px-4 pb-28">
      <Topbar title="Packaging" />
      {error && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-600">{error}</p>}

      {lowRows.length > 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <p><b>{lowRows.some(r => r.out) ? 'Some packaging has run out.' : 'Packaging is running low.'}</b> {lowRows.map(r => r.name).join(', ')}. Order more below.</p>
        </div>
      )}

      {onTheWay.length > 0 && (
        <Section title="On the way" hint="Check what arrives, then confirm.">
          {onTheWay.map(r => {
            const open = recv?.id === r.id;
            return (
              <div key={r.id} className="mb-2 rounded-2xl border-2 border-amber-300 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2 text-sm font-bold text-gray-900"><Truck size={16} className="text-amber-600" /> {r.carrierName} is bringing your packaging</div>
                <p className="mt-1 text-xs text-gray-500">{r.items.filter(i => sentQty(i) > 0).map(i => `${i.packagingProduct.name} × ${sentQty(i)}`).join(' · ')}</p>
                {r.carrierPhone && <a href={`tel:${r.carrierPhone}`} className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-amber-800"><Phone size={13} /> Call {r.carrierPhone}</a>}
                {!open ? (
                  <button onClick={() => setRecv({ id: r.id, code: '', counts: Object.fromEntries(r.items.map(i => [i.id, String(sentQty(i))])), note: '' })} className="mt-3 w-full rounded-xl bg-zana-primary py-3 text-sm font-black text-white">I received it</button>
                ) : (
                  <div className="mt-3 space-y-2 rounded-xl bg-amber-50 p-3">
                    <p className="text-xs text-amber-800">Ask the courier for the 4-digit code, then check the counts.</p>
                    {r.items.filter(i => sentQty(i) > 0).map(i => (
                      <div key={i.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{i.packagingProduct.name} <span className="text-xs text-gray-400">(sent {sentQty(i)})</span></span>
                        <input inputMode="numeric" value={recv!.counts[i.id] ?? ''} onChange={e => setRecv({ ...recv!, counts: { ...recv!.counts, [i.id]: e.target.value.replace(/\D/g, '') } })} className="w-20 rounded-lg border border-gray-200 bg-white p-2 text-right" /></div>
                    ))}
                    <input placeholder="Handover code" inputMode="numeric" maxLength={4} value={recv!.code} onChange={e => setRecv({ ...recv!, code: e.target.value.replace(/\D/g, '') })} className="w-full rounded-lg border border-gray-200 bg-white p-2.5 text-center text-xl font-black tracking-[0.5em]" />
                    <input placeholder="Note (optional)" value={recv!.note} onChange={e => setRecv({ ...recv!, note: e.target.value })} className="w-full rounded-lg border border-gray-200 bg-white p-2 text-xs" />
                    <div className="flex gap-2">
                      <button onClick={() => setRecv(null)} className="flex-1 rounded-lg border border-gray-200 bg-white py-2.5 text-xs font-bold text-gray-600">Back</button>
                      <button disabled={busy || recv!.code.length !== 4} onClick={() => run(async () => { await receivePackagingSupply(r.id, recv!.code, r.items.map(i => ({ itemId: i.id, receivedQty: Number(recv!.counts[i.id] ?? 0) })), recv!.note || undefined); setRecv(null); })} className="flex-1 rounded-lg bg-zana-primary py-2.5 text-xs font-bold text-white disabled:opacity-50">Confirm received</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </Section>
      )}

      <Section title="Your stock">
        {rows.length === 0 ? (
          <div className="rounded-2xl bg-white p-5 text-center text-sm text-gray-500 shadow-sm">You have no packaging yet. Order your first boxes below.</div>
        ) : (
          <div className="space-y-2">
            {rows.map(r => {
              const tone = r.out ? 'bg-red-50 text-red-600' : r.low ? 'bg-amber-50 text-amber-600' : 'bg-green-50 text-green-700';
              return (
                <div key={r.packagingProductId} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm">
                  <div className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl ${tone}`}>
                    <span className="text-2xl font-black leading-none">{Math.max(0, r.left)}</span>
                    <span className="mt-0.5 text-[10px] font-bold">{r.out ? 'OUT' : r.low ? 'LOW' : 'LEFT'}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-gray-900">{r.name}</p>
                    <p className="truncate text-xs text-gray-500">{r.used} used{r.inTransit ? ` · ${r.inTransit} on the way` : ''} · {r.attachedTo.length} dish{r.attachedTo.length === 1 ? '' : 'es'}</p>
                  </div>
                  <Thumb url={r.imageUrl} size={44} />
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-2 text-xs text-gray-400">Choose each dish’s box when you add or edit it in your <Link href="/products" className="font-bold text-zana-primary">Menu</Link>.</p>
      </Section>

      <Section title="Order more" hint={`You can keep up to ${data.capacity?.maxHold ?? 50} of each box.`}>
        <div className="space-y-2">
          {catalog.length === 0 && <p className="rounded-2xl bg-white p-4 text-sm text-gray-400 shadow-sm">Zana has not listed any packaging yet.</p>}
          {catalog.map(c => {
            const n = qty[c.id] ?? 0;
            const room = data.capacity?.perBox[c.id] ?? data.capacity?.maxHold ?? 50;
            const full = room < c.minSupplyQty;
            const set = (v: number) => setQty(q => ({ ...q, [c.id]: Math.max(0, Math.min(room, v)) }));
            const left = rows.find(r => r.packagingProductId === c.id);
            return (
              <div key={c.id} className={`rounded-2xl bg-white p-3 shadow-sm ${full ? 'opacity-60' : ''}`}>
                <div className="flex items-center gap-3">
                  <Thumb url={c.imageUrl} size={40} />
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-gray-900">{c.name}</p>
                    <p className="text-[11px] text-gray-500">{left ? `${Math.max(0, left.left)} left · ` : ''}{full ? 'You are at your limit' : `order up to ${room}`}</p></div>
                  <div className="flex items-center gap-1">
                    <button onClick={() => set(n - 1)} disabled={full || n === 0} className="rounded-full bg-gray-100 p-2 disabled:opacity-30"><Minus size={14} /></button>
                    <input inputMode="numeric" value={n === 0 ? '' : String(n)} placeholder="0" disabled={full}
                      onChange={e => set(Number(e.target.value.replace(/\D/g, '') || 0))}
                      className="w-14 rounded-lg border border-gray-200 py-1.5 text-center text-sm font-bold" />
                    <button onClick={() => set(n + 1)} disabled={full || n >= room} className="rounded-full bg-zana-primary p-2 text-white disabled:opacity-30"><Plus size={14} /></button>
                  </div>
                </div>
                {!full && (
                  <div className="mt-2 flex gap-1.5 pl-[52px]">
                    {[10, 25, room].filter((v, i, a) => v > 0 && v <= room && a.indexOf(v) === i).map(v => (
                      <button key={v} onClick={() => set(v)} className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-bold text-gray-600">{v === room && v !== 10 && v !== 25 ? `Max ${v}` : v}</button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="My requests">
        {history.length === 0 && <p className="rounded-2xl bg-white p-4 text-sm text-gray-400 shadow-sm">No requests yet.</p>}
        <ul className="space-y-2">
          {(showAll ? history : history.slice(0, 4)).map(r => {
            const [text, cls] = STATUS[r.status] ?? [r.status, 'bg-gray-100 text-gray-600'];
            return (
              <li key={r.id} className="rounded-2xl bg-white p-3 text-sm shadow-sm">
                <div className="flex items-center justify-between"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${cls}`}>{text}</span><span className="text-[11px] text-gray-400">{new Date(r.createdAt).toLocaleDateString()}</span></div>
                <p className="mt-1 text-xs text-gray-500">{r.items.filter(i => r.status === 'PENDING' || r.status === 'REJECTED' || r.status === 'CANCELLED' || sentQty(i) > 0).map(i => {
                  const got = r.status === 'RECEIVED' && i.receivedQty != null ? i.receivedQty : (r.status === 'PENDING' || r.status === 'REJECTED' || r.status === 'CANCELLED') ? i.quantity : sentQty(i);
                  return `${i.packagingProduct.name} × ${got}${got < i.quantity && r.status !== 'PENDING' && i.approvedQty != null && i.approvedQty < i.quantity ? ` (asked ${i.quantity})` : ''}`;
                }).join(' · ')}</p>
                {r.shortfall && <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-amber-700"><Check size={12} /> Some items arrived short — Zana has been told.</p>}
                {r.adminNote && <p className="mt-1 text-xs text-gray-600">Zana: {r.adminNote}</p>}
                {r.status === 'PENDING' && <button onClick={() => run(() => cancelPackagingRequest(r.id))} className="mt-1 text-xs font-bold text-red-600">Cancel request</button>}
              </li>
            );
          })}
        </ul>
        {history.length > 4 && <button onClick={() => setShowAll(v => !v)} className="mt-2 w-full rounded-xl bg-white py-2 text-xs font-bold text-gray-600 shadow-sm">{showAll ? 'Show fewer' : `Show all ${history.length}`}</button>}
      </Section>

      {picked.length > 0 && (
        <div className="fixed inset-x-0 bottom-16 z-30 px-4">
          <button onClick={sendRequest} disabled={busy} className="mx-auto flex w-full max-w-md items-center justify-between rounded-2xl bg-zana-primary px-5 py-3.5 font-black text-white shadow-xl disabled:opacity-60">
            <span>Send request</span><span className="text-sm font-bold opacity-90">{picked.length} item{picked.length > 1 ? 's' : ''} · {picked.reduce((s, [, v]) => s + v, 0)} pcs</span>
          </button>
        </div>
      )}
    </div>
  );
}
