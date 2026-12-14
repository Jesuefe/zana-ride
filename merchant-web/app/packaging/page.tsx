'use client';

import { useEffect, useState } from 'react';
import { Box, Plus, Trash2 } from 'lucide-react';
import Topbar from '../../components/Topbar';
import {
  PackagingOverview, PackagingCatalogItem, fetchPackaging, fetchPackagingCatalog, savePackagingRule,
  togglePackagingRule, deletePackagingRule, requestPackagingSupply, cancelPackagingRequest, receivePackagingSupply,
} from '../../lib/api/merchant';

const rwf = (n: number) => `${n.toLocaleString()} RWF`;

const Thumb = ({ url, size = 40 }: { url?: string | null; size?: number }) => url
  ? <img src={url} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-lg object-cover" />
  : <span style={{ width: size, height: size }} className="flex shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-300"><Box size={size / 2} /></span>;

export default function PackagingPage() {
  const [data, setData] = useState<PackagingOverview | null>(null);
  const [catalog, setCatalog] = useState<PackagingCatalogItem[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rule, setRule] = useState({ scope: 'ORDER', productId: '', packagingProductId: '', customName: '', customUnitPrice: '', quantityPer: '1' });
  const [qty, setQty] = useState<Record<string, string>>({});
  const [recv, setRecv] = useState<{ id: string; code: string; counts: Record<string, string>; note: string } | null>(null);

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

  const addRule = () => run(async () => {
    await savePackagingRule({
      scope: rule.scope, quantityPer: Number(rule.quantityPer || 1),
      ...(rule.scope === 'ITEM' ? { productId: rule.productId } : {}),
      ...(restaurant ? { packagingProductId: rule.packagingProductId } : { customName: rule.customName, customUnitPrice: Number(rule.customUnitPrice) }),
    });
    setRule(r => ({ ...r, packagingProductId: '', customName: '', customUnitPrice: '', productId: '' }));
  });

  const sendRequest = () => {
    const items = Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([id, v]) => ({ packagingProductId: id, quantity: Number(v) }));
    if (!items.length) { setError('Enter a quantity for at least one item.'); return; }
    run(async () => { await requestPackagingSupply(items); setQty({}); });
  };

  return (
    <div className="pb-24">
      <Topbar title="Packaging" />
      {error && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-600">{error}</p>}

      <div className="mb-4 rounded-2xl bg-white p-5 shadow-sm">
        <div className="mb-1 flex items-center gap-2"><Box size={18} className="text-zana-primary" /><h2 className="text-sm font-bold text-gray-900">How packaging works for you</h2></div>
        <p className="text-xs text-gray-500">
          {restaurant
            ? 'Packaging comes from Zana. Choose what each dish or order needs. Customers see it as a separate line at checkout, and the packaging charge goes to Zana, not to your settlement.'
            : 'You supply your own packaging. Set your own packaging charges below; they are paid to you with each order. Customers see them as a separate line at checkout.'}
        </p>
      </div>

      <div className="mb-4 rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-bold text-gray-900">Packaging used on orders</h2>
        {data.rules.length === 0 && <p className="mb-3 text-xs text-gray-400">No packaging set up yet. Orders are charged no packaging.</p>}
        <ul className="mb-4 space-y-2">
          {data.rules.map(r => (
            <li key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 p-3 text-sm">
              <Thumb url={r.packagingProduct?.imageUrl} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-gray-900">{r.packagingProduct?.name ?? r.customName} × {r.quantityPer}</p>
                <p className="text-[11px] text-gray-500">
                  {r.scope === 'ORDER' ? 'Once per order' : `Per unit of ${r.product?.name ?? 'item'}`} · {rwf(r.packagingProduct?.unitPrice ?? r.customUnitPrice ?? 0)} each
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-[11px] text-gray-500">
                  <input type="checkbox" checked={r.enabled} disabled={busy} onChange={e => run(() => togglePackagingRule(r.id, e.target.checked))} /> On
                </label>
                <button onClick={() => run(() => deletePackagingRule(r.id))} disabled={busy} aria-label="Remove" className="text-gray-400 hover:text-red-600"><Trash2 size={16} /></button>
              </div>
            </li>
          ))}
        </ul>

        <div className="grid gap-2 rounded-xl bg-gray-50 p-3 text-sm">
          <select value={rule.scope} onChange={e => setRule({ ...rule, scope: e.target.value })} className="rounded-lg border border-gray-200 p-2">
            <option value="ORDER">Once for every order</option>
            <option value="ITEM">For each unit of a menu item</option>
          </select>
          {rule.scope === 'ITEM' && (
            <select value={rule.productId} onChange={e => setRule({ ...rule, productId: e.target.value })} className="rounded-lg border border-gray-200 p-2">
              <option value="">Choose menu item…</option>
              {data.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          {restaurant ? (
            <div className="grid grid-cols-3 gap-2">
              {catalog.map(c => (
                <button type="button" key={c.id} onClick={() => setRule({ ...rule, packagingProductId: c.id })}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-center text-[11px] ${rule.packagingProductId === c.id ? 'border-zana-primary bg-white ring-2 ring-zana-primary' : 'border-gray-200 bg-white'}`}>
                  <Thumb url={c.imageUrl} size={56} />
                  <span className="font-semibold leading-tight text-gray-900">{c.name}</span>
                  <span className="text-gray-500">{rwf(c.unitPrice)}</span>
                </button>
              ))}
              {catalog.length === 0 && <p className="col-span-3 text-xs text-gray-400">Zana has not listed any packaging yet.</p>}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Packaging name" value={rule.customName} onChange={e => setRule({ ...rule, customName: e.target.value })} className="rounded-lg border border-gray-200 p-2" />
              <input placeholder="Price (RWF)" inputMode="numeric" value={rule.customUnitPrice} onChange={e => setRule({ ...rule, customUnitPrice: e.target.value.replace(/\D/g, '') })} className="rounded-lg border border-gray-200 p-2" />
            </div>
          )}
          <input placeholder="Quantity" inputMode="numeric" value={rule.quantityPer} onChange={e => setRule({ ...rule, quantityPer: e.target.value.replace(/\D/g, '') })} className="rounded-lg border border-gray-200 p-2" />
          <button onClick={addRule} disabled={busy} className="flex items-center justify-center gap-1 rounded-lg bg-zana-primary p-2 font-bold text-white disabled:opacity-50"><Plus size={16} /> Add packaging</button>
        </div>
      </div>

      {restaurant && (
        <>
          <div className="mb-4 rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-gray-900">Request supplies from Zana</h2>
            <ul className="mb-3 space-y-2">
              {catalog.map(c => (
                <li key={c.id} className="flex items-center justify-between gap-3 text-sm">
                  <Thumb url={c.imageUrl} />
                  <div className="min-w-0 flex-1"><p className="truncate font-semibold text-gray-900">{c.name}</p><p className="text-[11px] text-gray-500">{rwf(c.unitPrice)} · min {c.minSupplyQty}</p></div>
                  <input inputMode="numeric" placeholder="0" value={qty[c.id] ?? ''} onChange={e => setQty({ ...qty, [c.id]: e.target.value.replace(/\D/g, '') })} className="w-20 rounded-lg border border-gray-200 p-2 text-right" />
                </li>
              ))}
              {catalog.length === 0 && <p className="text-xs text-gray-400">Zana has not listed any packaging yet.</p>}
            </ul>
            <button onClick={sendRequest} disabled={busy || !catalog.length} className="w-full rounded-lg bg-zana-primary p-2.5 text-sm font-bold text-white disabled:opacity-50">Send request</button>
          </div>

          <div className="mb-4 rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-gray-900">My requests</h2>
            {data.requests.length === 0 && <p className="text-xs text-gray-400">No requests yet.</p>}
            <ul className="space-y-2">
              {data.requests.map(r => {
                const label: Record<string, [string, string]> = {
                  PENDING: ['Waiting for Zana', 'bg-gray-100 text-gray-600'], APPROVED: ['Approved — being prepared', 'bg-blue-50 text-blue-700'],
                  OUT_FOR_DELIVERY: ['On the way', 'bg-amber-50 text-amber-700'], RECEIVED: ['Received', 'bg-green-50 text-green-700'],
                  FULFILLED: ['Delivered', 'bg-green-50 text-green-700'], REJECTED: ['Declined', 'bg-red-50 text-red-600'], CANCELLED: ['Cancelled', 'bg-gray-100 text-gray-500'],
                };
                const [text, cls] = label[r.status] ?? [r.status, 'bg-gray-100 text-gray-600'];
                const open = recv?.id === r.id;
                return (
                  <li key={r.id} className="rounded-xl border border-gray-100 p-3 text-sm">
                    <div className="flex items-center justify-between"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${cls}`}>{text}</span><span className="text-[11px] text-gray-400">{new Date(r.createdAt).toLocaleDateString()}</span></div>
                    <p className="mt-1 text-xs text-gray-500">{r.items.map(i => `${i.packagingProduct.name} × ${r.status === 'RECEIVED' && i.receivedQty != null ? i.receivedQty : i.quantity}`).join(', ')}</p>
                    {r.shortfall && <p className="mt-1 text-xs font-semibold text-amber-700">Some items arrived short — Zana has been told.</p>}
                    {r.adminNote && <p className="mt-1 text-xs text-gray-600">Zana: {r.adminNote}</p>}
                    {r.status === 'PENDING' && <button onClick={() => run(() => cancelPackagingRequest(r.id))} className="mt-1 text-xs font-bold text-red-600">Cancel</button>}
                    {r.status === 'OUT_FOR_DELIVERY' && (
                      <div className="mt-2 rounded-lg bg-amber-50 p-3">
                        <p className="text-xs font-semibold text-amber-800">{r.carrierName} is bringing this to you{r.dispatchedAt ? ` · left ${new Date(r.dispatchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
                        {r.carrierPhone && <a href={`tel:${r.carrierPhone}`} className="mt-1 inline-block text-xs font-bold text-amber-900 underline">Call {r.carrierPhone}</a>}
                        {!open ? (
                          <button onClick={() => setRecv({ id: r.id, code: '', counts: Object.fromEntries(r.items.map(i => [i.id, String(i.quantity)])), note: '' })} className="mt-2 block w-full rounded-lg bg-zana-primary p-2 text-sm font-bold text-white">I received it</button>
                        ) : (
                          <div className="mt-2 space-y-2">
                            <p className="text-xs text-amber-800">Ask the courier for the 4-digit handover code and check the counts.</p>
                            {r.items.map(i => (
                              <div key={i.id} className="flex items-center justify-between gap-2 text-xs"><span className="truncate">{i.packagingProduct.name} (sent {i.quantity})</span>
                                <input inputMode="numeric" value={recv!.counts[i.id] ?? ''} onChange={e => setRecv({ ...recv!, counts: { ...recv!.counts, [i.id]: e.target.value.replace(/\D/g, '') } })} className="w-16 rounded-lg border border-gray-200 p-1.5 text-right" /></div>
                            ))}
                            <input placeholder="Handover code" inputMode="numeric" maxLength={4} value={recv!.code} onChange={e => setRecv({ ...recv!, code: e.target.value.replace(/\D/g, '') })} className="w-full rounded-lg border border-gray-200 p-2 text-center text-lg font-black tracking-[0.5em]" />
                            <input placeholder="Note (optional)" value={recv!.note} onChange={e => setRecv({ ...recv!, note: e.target.value })} className="w-full rounded-lg border border-gray-200 p-2 text-xs" />
                            <div className="flex gap-2">
                              <button onClick={() => setRecv(null)} className="flex-1 rounded-lg border border-gray-200 p-2 text-xs font-bold text-gray-600">Back</button>
                              <button disabled={busy || recv!.code.length !== 4} onClick={() => run(async () => { await receivePackagingSupply(r.id, recv!.code, r.items.map(i => ({ itemId: i.id, receivedQty: Number(recv!.counts[i.id] ?? 0) })), recv!.note || undefined); setRecv(null); })} className="flex-1 rounded-lg bg-zana-primary p-2 text-xs font-bold text-white disabled:opacity-50">Confirm received</button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="mb-1 text-sm font-bold text-gray-900">Packaging in stock</h2>
            {data.position?.lowCount ? <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-700">{data.position.lowCount} item{data.position.lowCount > 1 ? 's are' : ' is'} low or finished — request a refill above.</p> : null}
            {!data.position?.rows?.length ? <p className="text-xs text-gray-400">Nothing delivered yet.</p> : (
              <ul className="space-y-3">{data.position.rows.map(r => (
                <li key={r.packagingProductId} className="flex items-center gap-3">
                  <Thumb url={r.imageUrl} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{r.name}</p>
                    <p className="truncate text-xs text-gray-400">{r.attachedTo.join(', ') || 'Not attached to any dish'}</p>
                    <p className="text-xs text-gray-500">Received {r.received} · Used {r.used}{r.inTransit ? ` · ${r.inTransit} on the way` : ''}</p>
                  </div>
                  <div className="text-right">
                    <p className={`text-lg font-black ${r.out ? 'text-red-600' : r.low ? 'text-amber-600' : 'text-green-700'}`}>{r.left}</p>
                    <p className={`text-[10px] font-bold ${r.out ? 'text-red-600' : r.low ? 'text-amber-600' : 'text-gray-400'}`}>{r.out ? 'OUT' : r.low ? 'LOW' : 'left'}</p>
                  </div>
                </li>
              ))}</ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
