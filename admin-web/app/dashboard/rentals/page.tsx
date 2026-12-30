'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';

type Car = {
  id: string; make: string; model: string; plate: string; color: string; bodyType: string; pricePerDay: number; driverPerDay: number | null;
  approval: 'PENDING' | 'APPROVED' | 'REJECTED'; status: string; hasPapers: boolean; rejectReason?: string | null; shopStatus: string; shop?: { id: string; name: string };
};
type Booking = {
  id: string; status: string; startAt: string; endAt: string; days: number; withDriver: boolean; rentalPrice: number; depositAmount: number;
  depositRefunded: number; depositToShop: number; commissionAmount: number; commissionCollected: number; damageNote: string | null; resolutionNote: string | null; fuelLevel: string | null; kmAtReturn: number | null;
  car?: Car; shop?: { id: string; name: string }; customer?: { name: string; phone: string };
};

const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
const say = (e: unknown) => String((e as { message?: string })?.message ?? 'That did not work');
const STATUSES = ['', 'REQUESTED', 'ACCEPTED', 'DEPOSIT_PAID', 'ACTIVE', 'DISPUTED', 'COMPLETED', 'DECLINED', 'EXPIRED', 'CANCELLED'];

function Resolve({ b, onDone, onError }: { b: Booking; onDone: () => void; onError: (m: string) => void }) {
  const [refund, setRefund] = useState(String(b.depositAmount));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const toShop = Math.max(0, b.depositAmount - (Number(refund) || 0));
  return (
    <div className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3">
      <p className="text-xs font-bold text-red-800">Damage reported: “{b.damageNote}”</p>
      <p className="mt-1 text-xs text-slate-600">Deposit held: {rwf(b.depositAmount)}. Decide how much goes back to the customer; the rest is paid to the shop.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="text-xs font-semibold text-slate-600">Back to customer (RWF)
          <input value={refund} onChange={e => setRefund(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className="ml-2 w-28 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" /></label>
        <span className="text-xs text-slate-500">Shop gets {rwf(toShop)}</span>
      </div>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Why? (needed, at least 5 letters)" className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
      <button disabled={busy || note.trim().length < 5 || Number(refund) > b.depositAmount} onClick={async () => { setBusy(true); try { await api.post(`/admin/rentals/bookings/${b.id}/resolve`, { refundToCustomer: Number(refund), note: note.trim() }); onDone(); } catch (e) { onError(say(e)); } finally { setBusy(false); } }}
        className="mt-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Settle the deposit</button>
    </div>
  );
}

export default function RentalsAdminPage() {
  const [tab, setTab] = useState<'cars' | 'bookings'>('cars');
  const [approval, setApproval] = useState('PENDING');
  const [status, setStatus] = useState('DISPUTED');
  const [cars, setCars] = useState<Car[] | null>(null);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [err, setErr] = useState('');
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');

  const loadCars = useCallback(() => api.get<Car[]>(`/admin/rentals/cars${approval ? `?approval=${approval}` : ''}`).then(setCars).catch(e => setErr(say(e))), [approval]);
  const loadBookings = useCallback(() => api.get<Booking[]>(`/admin/rentals/bookings${status ? `?status=${status}` : ''}`).then(setBookings).catch(e => setErr(say(e))), [status]);
  useEffect(() => { if (tab === 'cars') loadCars(); }, [tab, loadCars]);
  useEffect(() => { if (tab === 'bookings') loadBookings(); }, [tab, loadBookings]);

  const papers = async (id: string) => {
    setErr('');
    try { const r = await api.get<{ url: string | null }>(`/admin/rentals/cars/${id}/papers`); if (r.url) window.open(r.url, '_blank', 'noopener'); else setErr('The papers cannot be opened right now.'); } catch (e) { setErr(say(e)); }
  };
  const review = async (id: string, approve: boolean) => {
    setErr(''); setBusy(id);
    try { await api.post(`/admin/rentals/cars/${id}/${approve ? 'approve' : 'reject'}`, approve ? {} : { reason: reason[id] ?? '' }); await loadCars(); } catch (e) { setErr(say(e)); } finally { setBusy(''); }
  };

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-6">
      <h1 className="text-2xl font-black text-slate-900">Car rentals</h1>
      <p className="text-sm text-slate-500">Check cars before they go live, watch bookings, and settle damage disputes. Shops are approved under Merchants (set their type to “Car rental shop”).</p>
      <div className="mt-4 flex gap-2">
        {(['cars', 'bookings'] as const).map(t => <button key={t} onClick={() => setTab(t)} className={`rounded-full px-4 py-2 text-xs font-bold ${tab === t ? 'bg-zana-primary text-white' : 'border border-slate-200 bg-white text-slate-700'}`}>{t === 'cars' ? 'Cars' : 'Bookings'}</button>)}
      </div>
      {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}

      {tab === 'cars' && (
        <>
          <div className="mt-3 flex gap-2">
            {['PENDING', 'APPROVED', 'REJECTED', ''].map(a => <button key={a || 'all'} onClick={() => setApproval(a)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${approval === a ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}>{a ? a[0] + a.slice(1).toLowerCase() : 'All'}</button>)}
          </div>
          {cars && cars.length === 0 && <p className="mt-4 rounded-xl bg-white p-6 text-center text-sm text-slate-500 ring-1 ring-slate-200">No cars here.</p>}
          <div className="mt-3 space-y-3">
            {cars?.map(c => (
              <div key={c.id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900">{c.make} {c.model} · {c.plate}</p>
                    <p className="text-xs text-slate-500">{c.shop?.name} (shop {c.shopStatus.toLowerCase()}) · {c.color} · {c.bodyType} · {rwf(c.pricePerDay)} / day{c.driverPerDay != null ? ` · driver +${c.driverPerDay.toLocaleString()}` : ''}</p>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${c.approval === 'APPROVED' ? 'bg-emerald-100 text-emerald-800' : c.approval === 'REJECTED' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>{c.approval}</span>
                </div>
                {c.rejectReason && <p className="mt-1 text-xs text-red-700">Reason given: {c.rejectReason}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button disabled={!c.hasPapers} onClick={() => papers(c.id)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40">{c.hasPapers ? 'Open papers' : 'No papers yet'}</button>
                  {c.approval !== 'APPROVED' && <button disabled={busy === c.id || !c.hasPapers} onClick={() => review(c.id, true)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Approve</button>}
                  {c.approval !== 'REJECTED' && (
                    <>
                      <input value={reason[c.id] ?? ''} onChange={e => setReason(r => ({ ...r, [c.id]: e.target.value }))} placeholder="Reason to send back" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                      <button disabled={busy === c.id || !(reason[c.id] ?? '').trim()} onClick={() => review(c.id, false)} className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-bold text-red-700 disabled:opacity-40">Send back</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === 'bookings' && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            {STATUSES.map(s => <button key={s || 'all'} onClick={() => setStatus(s)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${status === s ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}>{s ? s.replace('_', ' ').toLowerCase() : 'all'}</button>)}
          </div>
          {bookings && bookings.length === 0 && <p className="mt-4 rounded-xl bg-white p-6 text-center text-sm text-slate-500 ring-1 ring-slate-200">No bookings here.</p>}
          <div className="mt-3 space-y-3">
            {bookings?.map(b => (
              <div key={b.id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-slate-900">{b.car?.make} {b.car?.model} · {b.shop?.name}</p>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">{b.status.replace('_', ' ')}</span>
                </div>
                <p className="text-xs text-slate-500">{b.customer?.name} ({b.customer?.phone}) · {when(b.startAt)} to {when(b.endAt)} · {b.withDriver ? 'with driver' : 'self-drive'}</p>
                <p className="mt-1 text-xs text-slate-600">Rental {rwf(b.rentalPrice)} · deposit {rwf(b.depositAmount)} · commission {rwf(b.commissionAmount)}{b.status === 'COMPLETED' ? ` (collected ${rwf(b.commissionCollected)})` : ''}</p>
                {b.status === 'COMPLETED' && <p className="mt-1 text-xs text-slate-600">Deposit: {rwf(b.depositRefunded)} back to customer{b.depositToShop ? `, ${rwf(b.depositToShop)} to shop` : ''}.{b.resolutionNote ? ` Note: ${b.resolutionNote}` : ''}</p>}
                {b.status === 'DISPUTED' && <Resolve b={b} onDone={loadBookings} onError={setErr} />}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
