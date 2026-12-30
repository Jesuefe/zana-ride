'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Briefcase, CalendarDays, Check, Clock, MapPin, Plane, Users } from 'lucide-react';
import { useLivePickup } from '../../lib/useLivePickup';
import { PlaceSuggestion, getPlaceCoordinates, searchPlaces } from '../../lib/places-api';
import { toLocalInput } from '../../lib/api/rentals';
import { AirportDriver, KGL, airportDrivers, errText, requestAirportRide, rwf } from '../../lib/api/airport';

type Place = { address: string; lat?: number; lng?: number };
type Step = 'plan' | 'drivers' | 'review';

const STEPPER = 'flex h-11 w-11 items-center justify-center rounded-full border border-[#e3e8e2] bg-white text-xl font-bold text-[#17342b] disabled:opacity-40';

export default function AirportPage() {
  const router = useRouter();
  const { pickup, address: liveAddress } = useLivePickup();
  const [step, setStep] = useState<Step>('plan');
  const [direction, setDirection] = useState<'TO_AIRPORT' | 'FROM_AIRPORT'>('TO_AIRPORT');
  const [place, setPlace] = useState<Place>({ address: '' });
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<PlaceSuggestion[]>([]);
  const [when, setWhen] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(6, 0, 0, 0); return toLocalInput(d); });
  const [pax, setPax] = useState(1);
  const [bags, setBags] = useState(1);
  const [flight, setFlight] = useState('');
  const [drivers, setDrivers] = useState<AirportDriver[]>([]);
  const [price, setPrice] = useState(0);
  const [mins, setMins] = useState(30);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const typing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touched = useRef(false);

  // Start from where the rider is now; they can change it.
  useEffect(() => {
    if (!touched.current && liveAddress && pickup && !place.address) { setPlace({ address: liveAddress, lat: pickup.lat, lng: pickup.lng }); setQuery(liveAddress); }
  }, [liveAddress, pickup, place.address]);

  const onType = (v: string) => {
    touched.current = true;
    setQuery(v); setPlace({ address: v });
    if (typing.current) clearTimeout(typing.current);
    if (v.trim().length < 3) { setHits([]); return; }
    typing.current = setTimeout(() => { searchPlaces(v, pickup ?? undefined).then(setHits).catch(() => setHits([])); }, 250);
  };
  const choose = async (h: PlaceSuggestion) => {
    setHits([]);
    const c = await getPlaceCoordinates(h.placeId);
    const address = c?.address || `${h.primaryText}, ${h.secondaryText}`;
    setQuery(address); setPlace({ address, lat: c?.lat, lng: c?.lng });
  };

  const startAt = useMemo(() => { const d = new Date(when); return isNaN(d.getTime()) ? null : d; }, [when]);
  const minWhen = useMemo(() => toLocalInput(new Date(Date.now() + 2 * 3_600_000)), []);
  const tooSoon = !!startAt && startAt.getTime() < Date.now() + 2 * 3_600_000;
  const chosen = drivers.find(d => d.id === pick) ?? null;
  const home = direction === 'TO_AIRPORT' ? 'FROM' : 'TO';

  const findDrivers = async () => {
    setErr('');
    if (!place.address.trim()) { setErr('Enter your address first.'); return; }
    if (!startAt || tooSoon) { setErr('Airport rides must be booked at least 2 hours ahead.'); return; }
    setBusy(true);
    try {
      const r = await airportDrivers(startAt.toISOString());
      setDrivers(r.drivers); setPrice(r.price); setMins(r.acceptMinutes); setPick(r.drivers[0]?.id ?? '');
      setStep('drivers');
    } catch (e) { setErr(errText(e, 'Could not load drivers.')); } finally { setBusy(false); }
  };

  const send = async () => {
    if (!startAt || !chosen) return;
    setBusy(true); setErr('');
    const air = { address: KGL.address, lat: KGL.lat, lng: KGL.lng };
    const from = direction === 'TO_AIRPORT' ? place : air;
    const to = direction === 'TO_AIRPORT' ? air : place;
    try {
      const b = await requestAirportRide({
        direction, pickupAddress: from.address, pickupLat: from.lat, pickupLng: from.lng, dropoffAddress: to.address, dropoffLat: to.lat, dropoffLng: to.lng,
        startAt: startAt.toISOString(), passengers: pax, bags, flightNo: direction === 'FROM_AIRPORT' ? flight.trim() : undefined, driverId: chosen.id,
      });
      router.replace(`/airport/booking?id=${b.id}`);
    } catch (e) { setErr(errText(e, 'Could not send your request.')); setBusy(false); }
  };

  const back = () => (step === 'plan' ? router.push('/') : setStep(step === 'review' ? 'drivers' : 'plan'));
  const stamp = startAt ? startAt.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <main className="min-h-screen bg-[#fbf9f3] px-4 pb-52 pt-12 text-[#17342b]">
      <div className="flex items-center gap-3">
        <button onClick={back} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full border border-[#e3e8e2] bg-white"><ArrowLeft size={18} /></button>
        <h1 className="flex-1 text-xl font-extrabold">{step === 'plan' ? 'Airport ride' : step === 'drivers' ? 'Choose your driver' : 'Review and send'}</h1>
        {step === 'plan' && <Link href="/airport/mine" className="text-xs font-extrabold text-[#00A082]">My rides</Link>}
      </div>
      {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{err}</p>}

      {step === 'plan' && (
        <>
          <div className="mt-4 flex rounded-full bg-[#eceee8] p-1">
            {([['TO_AIRPORT', 'To the airport'], ['FROM_AIRPORT', 'From the airport']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setDirection(v)} className={'h-11 flex-1 rounded-full text-sm font-extrabold ' + (direction === v ? 'bg-white shadow-sm' : 'text-[#5d6f67]')}>{l}</button>
            ))}
          </div>

          <div className="relative mt-3 rounded-2xl border border-[#e3e8e2] bg-white px-4">
            <label className="block py-3">
              <span className="text-[11px] font-bold tracking-widest text-[#5d6f67]">{home === 'FROM' ? 'FROM' : 'TO'}</span>
              <span className="mt-0.5 flex items-center gap-2"><MapPin size={16} className="text-[#1e7a5c]" /><input value={query} onChange={e => onType(e.target.value)} onFocus={e => e.currentTarget.select()} placeholder="Type your address" className="w-full bg-transparent text-[15px] font-bold outline-none" />{query && <button type="button" onClick={() => { onType(''); setHits([]); }} aria-label="Clear address" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#eceee8] text-base font-bold text-[#5d6f67]">×</button>}</span>
            </label>
            {hits.length > 0 && (
              <ul className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-2xl border border-[#e3e8e2] bg-white shadow-lg">
                {hits.slice(0, 5).map(h => (
                  <li key={h.placeId}><button onClick={() => choose(h)} className="block w-full px-4 py-3 text-left"><span className="block text-sm font-bold">{h.primaryText}</span><span className="block text-xs text-[#5d6f67]">{h.secondaryText}</span></button></li>
                ))}
              </ul>
            )}
            <div className="h-px bg-[#eef1ec]" />
            <div className="py-3">
              <span className="text-[11px] font-bold tracking-widest text-[#5d6f67]">{home === 'FROM' ? 'TO' : 'FROM'}</span>
              <span className="mt-0.5 flex items-center gap-2 text-[15px] font-bold"><Plane size={16} className="text-[#17342b]" />{KGL.address}</span>
            </div>
          </div>

          <p className="mt-4 text-[11px] font-extrabold tracking-widest text-[#5d6f67]">{direction === 'TO_AIRPORT' ? 'PICK-UP' : 'FLIGHT LANDS'}</p>
          <label className="mt-2 flex items-center gap-3 rounded-2xl border border-[#e3e8e2] bg-white px-4 py-3">
            <CalendarDays size={20} className="text-[#1e7a5c]" /><Clock size={20} className="text-[#1e7a5c]" />
            <input type="datetime-local" value={when} min={minWhen} onChange={e => setWhen(e.target.value)} className="w-full bg-transparent text-[15px] font-bold outline-none" aria-label="Date and time" />
          </label>
          {tooSoon && <p className="mt-2 text-xs font-semibold text-red-700">Pick a time at least 2 hours from now.</p>}

          {direction === 'FROM_AIRPORT' && (
            <label className="mt-3 block rounded-2xl border border-[#e3e8e2] bg-white px-4 py-3">
              <span className="text-[11px] font-bold text-[#5d6f67]">Flight number (optional)</span>
              <input value={flight} onChange={e => setFlight(e.target.value.toUpperCase().slice(0, 10))} placeholder="WB 700" className="mt-1 block w-full bg-transparent text-base font-extrabold outline-none" />
              <span className="text-xs text-[#5d6f67]">Your driver can see it, to wait if your flight is late.</span>
            </label>
          )}

          <div className="mt-4 rounded-2xl border border-[#e3e8e2] bg-white px-4 py-1">
            {([['Passengers', Users, pax, setPax, 1, 6], ['Bags', Briefcase, bags, setBags, 0, 8]] as const).map(([label, Icon, val, set, min, max], i) => (
              <div key={label} className={'flex items-center justify-between py-2 ' + (i ? 'border-t border-[#eef1ec]' : '')}>
                <span className="flex items-center gap-2 text-[15px] font-bold"><Icon size={20} className="text-[#1e7a5c]" />{label}</span>
                <span className="flex items-center gap-3">
                  <button className={STEPPER} onClick={() => set(Math.max(min, val - 1))} disabled={val <= min} aria-label={`Fewer ${label.toLowerCase()}`}>−</button>
                  <span className="w-5 text-center text-lg font-extrabold">{val}</span>
                  <button className={STEPPER} onClick={() => set(Math.min(max, val + 1))} disabled={val >= max} aria-label={`More ${label.toLowerCase()}`}>+</button>
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-[#5d6f67]">Next you choose your driver. Every airport driver charges the same fixed price.</p>
          <Footer><button onClick={findDrivers} disabled={busy} className="w-full rounded-full bg-[#1e7a5c] py-4 text-[15px] font-extrabold text-white disabled:opacity-60">{busy ? 'Looking…' : 'Next: choose a driver'}</button></Footer>
        </>
      )}

      {step === 'drivers' && (
        <>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-[#c7e3d6] bg-[#e4f2ec] px-4 py-3">
            <div className="min-w-0"><p className="truncate text-[13px] font-extrabold text-[#145c44]">{direction === 'TO_AIRPORT' ? 'To' : 'From'} Kigali Airport</p><p className="text-xs text-[#3f6357]">{stamp} · {pax} {pax === 1 ? 'person' : 'people'} · {bags} {bags === 1 ? 'bag' : 'bags'}</p></div>
            <div className="text-right"><p className="text-[10px] font-bold tracking-widest text-[#3f6357]">FIXED PRICE</p><p className="text-lg font-extrabold text-[#145c44]">{rwf(price)}</p></div>
          </div>
          {drivers.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-[#cfd8d1] bg-white p-6 text-center text-sm text-[#5d6f67]">No airport driver is free at that time. Try a different time.<button onClick={() => setStep('plan')} className="mt-3 block w-full rounded-full border border-[#cfd8d1] py-3 font-extrabold text-[#17342b]">Change time</button></div>
          ) : (
            <>
              <p className="mt-3 text-xs leading-5 text-[#5d6f67]">These drivers are registered for airport rides and free at your time. The price is the same for every driver.</p>
              <ul className="mt-2 space-y-2.5">
                {drivers.map(d => (
                  <li key={d.id}>
                    <button onClick={() => setPick(d.id)} aria-pressed={pick === d.id} className={'flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left ' + (pick === d.id ? 'border-2 border-[#1e7a5c]' : 'border border-[#e3e8e2]')}>
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#17342b] text-lg font-extrabold text-white">
                        {d.photoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={d.photoUrl} alt="" className="h-full w-full object-cover" /> : d.name.split(' ').map(w => w[0]).slice(0, 2).join('')}
                      </span>
                      <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><b className="truncate text-[15px]">{d.name}</b><span className="shrink-0 text-xs font-bold text-[#145c44]">★ {d.rating.toFixed(1)} · {d.trips} trips</span></span><span className="block truncate text-[13px] text-[#5d6f67]">{d.car}</span></span>
                      <span className={'flex h-6 w-6 shrink-0 items-center justify-center rounded-full ' + (pick === d.id ? 'bg-[#1e7a5c] text-white' : 'border-2 border-[#cfd8d1]')}>{pick === d.id && <Check size={14} strokeWidth={3} />}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <Footer><button onClick={() => setStep('review')} disabled={!chosen} className="w-full rounded-full bg-[#1e7a5c] py-4 text-[15px] font-extrabold text-white disabled:opacity-60">Continue with {chosen?.name.split(' ')[0]}</button></Footer>
            </>
          )}
        </>
      )}

      {step === 'review' && chosen && (
        <>
          <div className="mt-4 rounded-2xl border border-[#e3e8e2] bg-white p-4">
            <p className="text-[15px] font-extrabold">{chosen.name}</p>
            <p className="text-[13px] text-[#5d6f67]">{chosen.car} · ★ {chosen.rating.toFixed(1)}</p>
            <div className="my-3 h-px bg-[#eef1ec]" />
            <p className="text-sm font-bold">{direction === 'TO_AIRPORT' ? place.address : KGL.address}</p>
            <p className="my-1 text-xs text-[#5d6f67]">{stamp}</p>
            <p className="text-sm font-bold">{direction === 'TO_AIRPORT' ? KGL.address : place.address}</p>
            <p className="mt-1 text-xs text-[#5d6f67]">{pax} {pax === 1 ? 'passenger' : 'passengers'} · {bags} {bags === 1 ? 'bag' : 'bags'}</p>
          </div>
          <div className="mt-3 flex items-center justify-between rounded-2xl border border-[#e3e8e2] bg-white px-4 py-3 text-[15px] font-extrabold"><span>Fixed price</span><span>{rwf(price)}</span></div>
          <p className="mt-1 px-1 text-xs text-[#5d6f67]">The mobile money fee is shown when you pay.</p>
          <div className="mt-3 rounded-2xl border border-[#c7e3d6] bg-[#e4f2ec] p-4 text-[13px] font-semibold leading-5 text-[#145c44]">{chosen.name.split(' ')[0]} has <b>{mins} minutes</b> to accept. If he or she cannot, we send your request to the next driver with the same car type at the same time. You pay only after someone accepts, and the trip is then saved to your appointments.</div>
          <p className="mt-3 text-xs leading-5 text-[#5d6f67]">Free cancellation until 24 hours before pick-up. Later than that, a small cancellation fee goes to your driver.</p>
          <Footer><button onClick={send} disabled={busy} className="w-full rounded-full bg-[#1e7a5c] py-4 text-[15px] font-extrabold text-white disabled:opacity-60">{busy ? 'Sending…' : `Send request to ${chosen.name.split(' ')[0]}`}</button></Footer>
        </>
      )}
    </main>
  );
}

function Footer({ children }: { children: React.ReactNode }) {
  return <div className="fixed left-0 right-0 z-20 bg-gradient-to-t from-[#fbf9f3] via-[#fbf9f3] to-transparent px-4 pb-2 pt-6" style={{ bottom: 'calc(92px + env(safe-area-inset-bottom))' }}><div className="mx-auto max-w-[480px]">{children}</div></div>;
}
