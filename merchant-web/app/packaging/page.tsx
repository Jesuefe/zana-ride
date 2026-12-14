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

  if (!data) return <div className="pb-24"><Topbar title="Packaging" />{error ? <p className="text-sm text-red-600">{error}</p> : <p className="text-sm text-gray-400">Loading…</p>}</div>;
  const restaurant = data.merchantType === 'RESTAURANT';

  // ── Retail stores bring their own packaging: nothing to order, just a read-only summary.
  if (!restaurant) {
    const mine = data.rules.filter(r => r.enabled);
    return (
      <div className="pb-24">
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
  const total = picked.reduce((s, [id, v]) => s + v * (catalog.find(c => c.id === id)?.unitPrice ?? 0), 0);
  const step = (c: PackagingCatalogItem, dir: 1 | -1) => setQty(q => {
    const cur = q[c.id] ?? 0;
    const next = dir === 1 ? (cur === 0 ? c.minSupplyQty : cur + Math.max(1, Math.round(c.minSupplyQty / 2) || 1)) : (cur <= c.minSupplyQty ? 0 : cur - Math.max(1, Math.round(c.minSupplyQty / 2) || 1));
    return { ...q, [c.id]: next };
  });
  const sendRequest = () => run(async () => { await requestPackagingSupply(picked.map(([packagingProductId, quantity]) => ({ packagingProductId, quantity }))); setQty({}); });

  return (
    <div className="pb-28">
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
                <p className="mt-1 text-xs text-gray-500">{r.items.map(i => `${i.packagingProduct.name} × ${i.quantity}`).join(' · ')}</p>
                {r.carrierPhone && <a href={`tel:${r.carrierPhone}`} className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-amber-800"><Phone size={13} /> Call {r.carrierPhone}</a>}
                {!open ? (
                  <button onClick={() => setRecv({ id: r.id, code: '', counts: Object.fromEntries(r.items.map(i => [i.id, String(i.quantity)])), note: '' })} className="mt-3 w-full rounded-xl bg-zana-primary py-3 text-sm font-black text-white">I received it</button>
                ) : (
                  <div className="mt-3 space-y-2 rounded-xl bg-amber-50 p-3">
                    <p className="text-xs text-amber-800">Ask the courier for the 4-digit code, then check the counts.</p>
                    {r.items.map(i => (
                      <div key={i.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{i.packagingProduct.name} <span className="text-xs text-gray-400">(sent {i.quantity})</span></span>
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

      <Section title="Your stock" hint="What you have left. It goes down as customers order.">
        {rows.length === 0 ? (
          <div className="rounded-2xl bg-white p-5 text-center text-sm text-gray-500 shadow-sm">You have no packaging yet. Order your first boxes below.</div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {rows.map(r => {
              const pct = r.received > 0 ? Math.max(0, Math.min(100, Math.round((r.left / r.received) * 100))) : 0;
              const tone = r.out ? 'text-red-600' : r.low ? 'text-amber-600' : 'text-green-700';
              return (
                <div key={r.packagingProductId} className={`rounded-2xl bg-white p-4 shadow-sm ${r.out ? 'ring-2 ring-red-200' : r.low ? 'ring-2 ring-amber-200' : ''}`}>
                  <div className="flex items-center gap-3">
                    <Thumb url={r.imageUrl} size={52} />
                    <div className="min-w-0 flex-1"><p className="truncate font-bold text-gray-900">{r.name}</p><p className="truncate text-xs text-gray-400">{r.attachedTo.length ? `Used for ${r.attachedTo.join(', ')}` : 'Not used on any dish yet'}</p></div>
                    <div className="text-right"><p className={`text-2xl font-black leading-none ${tone}`}>{r.left}</p><p className={`text-[10px] font-bold ${tone}`}>{r.out ? 'OUT' : r.low ? 'LOW' : 'LEFT'}</p></div>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-100"><div className={`h-full ${r.out ? 'bg-red-500' : r.low ? 'bg-amber-500' : 'bg-green-500'}`} style={{ width: `${pct}%` }} /></div>
                  <p className="mt-1.5 text-[11px] text-gray-500">Received {r.received} · Used {r.used}{r.inTransit ? ` · ${r.inTransit} on the way` : ''}</p>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-2 px-1 text-xs text-gray-400">Which box a dish uses is chosen when you add or edit the dish in your <Link href="/products" className="font-bold text-zana-primary">Menu</Link>.</p>
      </Section>

      <Section title="Order more" hint="Zana delivers it to you. You confirm when it arrives." badge={total > 0 ? <span className="rounded-full bg-gray-900 px-2.5 py-1 text-xs font-bold text-white">{rwf(total)} value</span> : undefined}>
        <div className="space-y-2">
          {catalog.length === 0 && <p className="rounded-2xl bg-white p-4 text-sm text-gray-400 shadow-sm">Zana has not listed any packaging yet.</p>}
          {catalog.map(c => {
            const n = qty[c.id] ?? 0;
            const need = rows.find(r => r.packagingProductId === c.id);
            return (
              <div key={c.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm">
                <Thumb url={c.imageUrl} size={48} />
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-gray-900">{c.name}</p><p className="text-[11px] text-gray-500">{rwf(c.unitPrice)} each · min {c.minSupplyQty}{need && (need.low || need.out) ? <span className="ml-1 font-bold text-amber-600">· running low</span> : null}</p></div>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => step(c, -1)} disabled={n === 0} className="rounded-full bg-gray-100 p-2 disabled:opacity-30"><Minus size={14} /></button>
                  <b className="w-10 text-center text-sm">{n}</b>
                  <button onClick={() => step(c, 1)} className="rounded-full bg-zana-primary p-2 text-white"><Plus size={14} /></button>
                </div>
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
                <p className="mt-1 text-xs text-gray-500">{r.items.map(i => `${i.packagingProduct.name} × ${r.status === 'RECEIVED' && i.receivedQty != null ? i.receivedQty : i.quantity}`).join(' · ')}</p>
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
