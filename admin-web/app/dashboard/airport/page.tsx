'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';
import { PageHeader, StatusBadge, EmptyState, TableCard } from '../../../components/ui';

type Driver = {
  id: string; name: string; phone: string; car: string; plate: string; rating: number; trips: number;
  isAirportDriver: boolean; airportOpen: boolean; missed: number; hasApprovedCar: boolean;
};
type Config = { price: number; acceptMinutes: number; payMinutes: number; commissionPct: number; freeCancelHrs: number };
type Booking = {
  id: string; status: string; direction: string; pickupAddress: string; dropoffAddress: string; startAt: string; price: number; payState: string | null;
  stillOnAt: string | null; driver: { name: string; phone: string | null } | null; customer?: { name: string; phone: string };
};

const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
const say = (e: unknown) => String((e as { message?: string })?.message ?? 'That did not work');

export default function AirportPage() {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    api.get<Driver[]>('/admin/airport/drivers').then(setDrivers).catch(e => setMsg(say(e)));
    api.get<Config>('/admin/airport/config').then(c => { setCfg(c); setForm({ price: String(c.price), acceptMinutes: String(c.acceptMinutes), payMinutes: String(c.payMinutes), commissionPct: String(c.commissionPct), freeCancelHrs: String(c.freeCancelHrs) }); }).catch(() => {});
    api.get<Booking[]>('/admin/airport/bookings').then(setBookings).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggle = async (d: Driver) => {
    setBusy(d.id); setMsg('');
    try { await api.patch(`/admin/airport/drivers/${d.id}`, { enabled: !d.isAirportDriver }); load(); }
    catch (e) { setMsg(say(e).replace(/_/g, ' ').toLowerCase()); } finally { setBusy(''); }
  };
  const save = async () => {
    setBusy('cfg'); setMsg('');
    try { await api.patch('/admin/airport/config', Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v)]))); setMsg('Saved'); load(); }
    catch (e) { setMsg(say(e)); } finally { setBusy(''); }
  };

  const airportCount = drivers.filter(d => d.isAirportDriver).length;

  return (
    <>
      <PageHeader eyebrow="Operations" title="Airport rides" desc="Choose which drivers take airport rides, set the one fixed price, and watch every booking. Waiting requests also show on the Overview page." />
      {msg && <p role="status" className="mb-4 rounded-xl bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-700">{msg}</p>}

      <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-extrabold text-slate-900">Price and timing</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {([['price', 'Fixed price (RWF)'], ['acceptMinutes', 'Driver answers within (min)'], ['payMinutes', 'Rider pays within (min)'], ['commissionPct', 'Zana share (%)'], ['freeCancelHrs', 'Free cancel until (h before)']] as const).map(([k, label]) => (
            <label key={k} className="block text-xs font-semibold text-slate-600">{label}
              <input value={form[k] ?? ''} onChange={e => setForm({ ...form, [k]: e.target.value.replace(/[^0-9]/g, '') })} inputMode="numeric" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900" />
            </label>
          ))}
        </div>
        <button onClick={save} disabled={busy === 'cfg' || !cfg} className="mt-4 rounded-xl bg-[#00806A] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">Save</button>
      </section>

      <h2 className="mb-2 text-sm font-extrabold text-slate-900">Drivers <span className="font-medium text-slate-400">· {airportCount} on airport rides</span></h2>
      <p className="mb-3 max-w-2xl text-xs text-slate-500">An airport driver gets Rides and Appointments tabs, and no Deliveries tab. They keep normal rides. Only approved drivers with an approved car can be switched on, and a driver with upcoming airport rides cannot be switched off.</p>
      <TableCard>
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-500"><th className="px-4 py-3">Driver</th><th className="px-4 py-3">Car</th><th className="px-4 py-3">Rating</th><th className="px-4 py-3">Missed</th><th className="px-4 py-3 text-right">Airport rides</th></tr></thead>
          <tbody>
            {drivers.map(d => (
              <tr key={d.id} className="border-b border-slate-50 last:border-0">
                <td className="px-4 py-3"><p className="font-bold text-slate-900">{d.name}</p><p className="text-xs text-slate-500">{d.phone}</p></td>
                <td className="px-4 py-3 text-slate-700">{d.car}<p className="text-xs text-slate-400">{d.plate}{!d.hasApprovedCar && ' · car not approved'}</p></td>
                <td className="px-4 py-3 text-slate-700">★ {d.rating.toFixed(1)} · {d.trips} trips</td>
                <td className="px-4 py-3">{d.missed >= 3 ? <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">{d.missed} missed</span> : d.missed}</td>
                <td className="px-4 py-3 text-right">
                  <button role="switch" aria-checked={d.isAirportDriver} aria-label={`Airport rides for ${d.name}`} disabled={busy === d.id || (!d.isAirportDriver && !d.hasApprovedCar)} onClick={() => toggle(d)}
                    className={'relative h-7 w-12 rounded-full transition disabled:opacity-40 ' + (d.isAirportDriver ? 'bg-[#00806A]' : 'bg-slate-300')}>
                    <span className={'absolute top-1 h-5 w-5 rounded-full bg-white transition-all ' + (d.isAirportDriver ? 'left-6' : 'left-1')} />
                  </button>
                </td>
              </tr>
            ))}
            {drivers.length === 0 && <tr><td colSpan={5}><EmptyState title="No approved drivers yet" /></td></tr>}
          </tbody>
        </table>
      </TableCard>

      <h2 className="mb-2 mt-8 text-sm font-extrabold text-slate-900">Bookings</h2>
      <TableCard>
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-500"><th className="px-4 py-3">Pick-up</th><th className="px-4 py-3">Trip</th><th className="px-4 py-3">Rider</th><th className="px-4 py-3">Driver</th><th className="px-4 py-3">Price</th><th className="px-4 py-3">Status</th></tr></thead>
          <tbody>
            {bookings.map(b => (
              <tr key={b.id} className="border-b border-slate-50 last:border-0">
                <td className="px-4 py-3 font-semibold text-slate-900">{when(b.startAt)}</td>
                <td className="px-4 py-3 text-slate-600"><span className="text-xs">{b.direction === 'TO_AIRPORT' ? 'To airport' : 'From airport'}</span><p className="max-w-[220px] truncate text-xs text-slate-400">{b.pickupAddress}</p></td>
                <td className="px-4 py-3 text-slate-700">{b.customer?.name}<p className="text-xs text-slate-400">{b.customer?.phone}</p></td>
                <td className="px-4 py-3 text-slate-700">{b.driver?.name ?? '—'}{b.driver && !b.stillOnAt && b.status === 'PAID' && <p className="text-xs text-amber-600">Not confirmed yet</p>}</td>
                <td className="px-4 py-3 text-slate-700">{rwf(b.price)}</td>
                <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
              </tr>
            ))}
            {bookings.length === 0 && <tr><td colSpan={6}><EmptyState title="No airport bookings yet" hint="They appear here as riders book." /></td></tr>}
          </tbody>
        </table>
      </TableCard>
    </>
  );
}
