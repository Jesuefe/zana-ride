'use client';

import { useEffect, useState } from 'react';
import { Phone, Copy, Check, Plane, Car, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api/client';

type AirportRow = {
  offerId: string; bookingId: string; direction: string; pickupAddress: string; dropoffAddress: string; startAt: string; rider: string;
  attempt: number; driver: { id: string; name: string; phone: string | null } | null; secondsLeft: number; urgent: boolean; script: string;
};
type RentalRow = {
  bookingId: string; car: string; renter: string; startAt: string; endAt: string; shop: { id: string; name: string; phone: string | null };
  waitingMin: number; overdueMin: number; overdue: boolean; isNew: boolean; script: string;
};

const when = (d: string) => new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const span = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`);

function CallButtons({ phone, script, kind, id, label }: { phone: string | null; script: string; kind: string; id: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const log = () => { api.post('/admin/airport/call-log', { kind, id }).catch(() => {}); };
  const copy = async () => { try { await navigator.clipboard.writeText(script); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ } };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {phone
        ? <a href={`tel:${phone}`} onClick={log} className="inline-flex items-center gap-1.5 rounded-full bg-[#00806A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#006A58]"><Phone size={13} /> {label}</a>
        : <span className="rounded-full bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-500">No phone on file</span>}
      <button onClick={copy} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50" title={script}>
        {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy what to say'}
      </button>
    </div>
  );
}

/** Airport rides waiting on a driver and rental requests waiting on a shop, with a call button for each. */
export default function WaitingPanel() {
  const [air, setAir] = useState<AirportRow[] | null>(null);
  const [rent, setRent] = useState<RentalRow[] | null>(null);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [, setTick] = useState(0);

  useEffect(() => {
    let off = false;
    const load = () => {
      api.get<AirportRow[]>('/admin/airport/waiting').then(v => { if (!off) { setAir(v); setLoadedAt(Date.now()); } }).catch(() => { if (!off) setAir(a => a ?? []); });
      api.get<RentalRow[]>('/admin/rentals/waiting').then(v => { if (!off) setRent(v); }).catch(() => { if (!off) setRent(r => r ?? []); });
    };
    load();
    const poll = setInterval(load, 10000);
    const tick = setInterval(() => setTick(n => n + 1), 1000);
    return () => { off = true; clearInterval(poll); clearInterval(tick); };
  }, []);

  const airRows = air ?? [];
  const rentRows = rent ?? [];
  // Seconds tick down between refreshes without asking the server every second.
  const left = (r: AirportRow) => Math.max(0, r.secondsLeft - Math.floor((Date.now() - loadedAt) / 1000));
  const urgent = airRows.filter(r => left(r) <= 300).length + rentRows.filter(r => r.overdue || r.isNew).length;
  const total = airRows.length + rentRows.length;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="Requests waiting for an answer">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className={'flex h-10 w-10 items-center justify-center rounded-xl ' + (urgent ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700')}><Phone size={19} /></div>
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-slate-900">Requests waiting for an answer</h2>
            <p className="text-xs text-slate-500">{air === null && rent === null ? 'Loading…' : total === 0 ? 'Nothing waiting. Every driver and shop has answered.' : `${airRows.length} airport ride${airRows.length === 1 ? '' : 's'} and ${rentRows.length} rental request${rentRows.length === 1 ? '' : 's'} waiting`}</p>
          </div>
        </div>
        {urgent > 0 && <span className="rounded-full bg-rose-500 px-3 py-1 text-xs font-extrabold text-white">{urgent} to call now</span>}
      </div>

      <div className="grid gap-px bg-slate-100 xl:grid-cols-2">
        <div className="bg-white p-4">
          <p className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-600"><Plane size={14} /> Airport rides waiting for a driver <span className="font-medium normal-case tracking-normal text-slate-400">· 30 minutes each</span></p>
          {airRows.length === 0 ? <p className="rounded-xl bg-slate-50 px-3 py-4 text-sm text-slate-500">No airport rides are waiting.</p> : (
            <ul className="space-y-3">
              {airRows.map(r => (
                <li key={r.offerId} className={'rounded-xl border p-3 ' + (left(r) <= 300 ? 'border-rose-200 bg-rose-50/60' : 'border-slate-100 bg-slate-50/60')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">{r.rider} · {r.direction === 'TO_AIRPORT' ? 'to the airport' : 'from the airport'}</p>
                      <p className="truncate text-xs text-slate-500">{r.pickupAddress} to {r.dropoffAddress}</p>
                      <p className="mt-1 text-xs text-slate-600">Pick-up {when(r.startAt)} · asked <b>{r.driver?.name ?? 'driver'}</b>{r.attempt > 1 ? ` (driver ${r.attempt})` : ''}</p>
                    </div>
                    <span className={'shrink-0 rounded-lg px-2.5 py-1 text-sm font-extrabold tabular-nums ' + (left(r) <= 300 ? 'bg-rose-500 text-white' : 'bg-emerald-100 text-emerald-800')}>{clock(left(r))}</span>
                  </div>
                  <div className="mt-3"><CallButtons phone={r.driver?.phone ?? null} script={r.script} kind="airport" id={r.bookingId} label={`Call ${r.driver?.name?.split(' ')[0] ?? 'driver'}`} /></div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white p-4">
          <p className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-600"><Car size={14} /> Rental requests waiting for a shop <span className="font-medium normal-case tracking-normal text-slate-400">· 2 hours each</span></p>
          {rentRows.length === 0 ? <p className="rounded-xl bg-slate-50 px-3 py-4 text-sm text-slate-500">No rental requests are waiting.</p> : (
            <ul className="space-y-3">
              {rentRows.map(r => (
                <li key={r.bookingId} className={'rounded-xl border p-3 ' + (r.overdue ? 'border-rose-200 bg-rose-50/60' : r.isNew ? 'border-amber-200 bg-amber-50/60' : 'border-slate-100 bg-slate-50/60')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">{r.car} · {r.renter}</p>
                      <p className="truncate text-xs text-slate-500">{r.shop.name}</p>
                      <p className="mt-1 text-xs text-slate-600">{when(r.startAt)} to {when(r.endAt)}</p>
                    </div>
                    <span className={'inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-extrabold ' + (r.overdue ? 'bg-rose-500 text-white' : r.isNew ? 'bg-amber-200 text-amber-900' : 'bg-slate-200 text-slate-700')}>
                      {r.overdue && <AlertTriangle size={12} />}{r.overdue ? `Overdue ${span(r.overdueMin)}` : r.isNew ? 'Just in' : `Waiting ${span(r.waitingMin)}`}
                    </span>
                  </div>
                  <div className="mt-3"><CallButtons phone={r.shop.phone} script={r.script} kind="rental" id={r.bookingId} label="Call shop now" /></div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
