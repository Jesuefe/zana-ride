'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';
import { CalendarClock, Heart, Loader2, MapPin, MessageCircle, Phone, PhoneCall, Plus, Search, X } from 'lucide-react';
import { ApiTrip, StopQuote, cancelStopRequest, quoteStop, requestStop } from '../../lib/api/trips';
import { PlaceSuggestion, getPlaceCoordinates, searchPlaces } from '../../lib/places-api';
import { useLang } from '../../lib/LangContext';

// "1 hour 5 mins" / "13 mins" (Google's duration text) -> minutes.
export function minutesFromText(text?: string | null): number | null {
  if (!text) return null;
  const h = /(\d+)\s*h/i.exec(text);
  const m = /(\d+)\s*min/i.exec(text);
  if (!h && !m) return null;
  return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
}

export function dropoffClock(durationText?: string | null, now = new Date()): string | null {
  const mins = minutesFromText(durationText);
  if (mins == null) return null;
  const d = new Date(now.getTime() + mins * 60_000);
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' });
}

export const isAirport = (address?: string | null) => /airport|kigali international|\bKGL\b/i.test(address ?? '');

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useLang();
  return (
    <div className="fixed inset-0 z-[110] flex items-end bg-black/40" onClick={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()} className="w-full rounded-t-3xl bg-white p-5 pb-8 shadow-2xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-xl font-black text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t('Close')} className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Tap "Chat" or "Call" in one place. Calls go through the app, so neither side sees the other's number.
export function ContactDriverSheet({ onClose, onChat, onCall, onCallDirect }: { onClose: () => void; onChat: () => void; onCall: () => void; onCallDirect: () => void }) {
  const { t } = useLang();
  const Option = ({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) => (
    <button type="button" onClick={() => { onClose(); onClick(); }} className="flex flex-1 flex-col items-center gap-2 rounded-2xl p-3 active:scale-95">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-gray-900">{icon}</span>
      <span className="text-center text-sm font-semibold text-gray-800">{label}</span>
    </button>
  );
  return (
    <Sheet title={t('Contact driver')} onClose={onClose}>
      <div className="flex">
        <Option icon={<MessageCircle size={26} />} label={t('Chat with driver')} onClick={onChat} />
        <Option icon={<PhoneCall size={26} />} label={t('Call driver in-app')} onClick={onCall} />
        <Option icon={<Phone size={26} />} label={t('Call directly')} onClick={onCallDirect} />
      </div>
      <p className="mt-2 text-center text-xs text-gray-500">{t('In-app calls are free and keep your number private. A direct call uses your airtime and shares your number.')}</p>
    </Sheet>
  );
}

export function WaitingInfoSheet({ onClose, freeMinutes, perMinute }: { onClose: () => void; freeMinutes: number; perMinute: number }) {
  const { t } = useLang();
  return (
    <Sheet title={t('Free waiting time')} onClose={onClose}>
      <p className="text-base leading-relaxed text-gray-600">
        {t('Your driver waits for you free of charge for')} {freeMinutes} {t('minutes after arriving. After that, your fare increases by')} <b>{perMinute.toLocaleString()} RWF</b> {t('for each extra minute.')}
      </p>
    </Sheet>
  );
}

// The blue strip that sits on top of the sheet once the driver has arrived.
export function WaitingBanner({ seconds, freeSeconds, onOpen }: { seconds: number; freeSeconds: number; onOpen: () => void }) {
  const { t } = useLang();
  const free = seconds < freeSeconds;
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return (
    <button type="button" onClick={onOpen} className={`mt-3 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold text-white ${free ? 'bg-indigo-600' : 'bg-red-600'}`}>
      <span aria-hidden>⏳</span>
      {free ? `${t('Free waiting time')}: ${fmt(freeSeconds - seconds)}` : `${t('Paid waiting')}: ${fmt(seconds - freeSeconds)}`}
      <span aria-hidden>⌄</span>
    </button>
  );
}

const METHOD: Record<string, string> = { CASH: 'Cash', WALLET: 'Zana wallet', MOMO: 'Mobile money', MOBILE_MONEY: 'Mobile money', CARD: 'Card' };
const CATEGORY: Record<string, string> = { BIKE: 'Moto', ECONOMY: 'Economy', COMFORT: 'Comfort' };

const STOP_OPEN = ['REQUESTED', 'ACCEPTED', 'ARRIVED'];
export const canAddStop = (trip: Pick<ApiTrip, 'status' | 'stopStatus'>) =>
  ['DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'].includes(trip.status) &&
  !(trip.stopStatus && (STOP_OPEN.includes(trip.stopStatus) || trip.stopStatus === 'DONE'));

function StopRow({ trip, freeMinutes, onChanged }: { trip: ApiTrip; freeMinutes: number; onChanged: () => void }) {
  const { t } = useLang();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (trip.stopStatus !== 'ARRIVED') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [trip.stopStatus]);

  const st = trip.stopStatus;
  if (!st || st === 'CANCELLED' || st === 'SKIPPED') return null;
  let note = '';
  if (st === 'REQUESTED') note = t('Waiting for your driver to accept');
  else if (st === 'ACCEPTED') note = `${t('Stop added')} · +${(trip.stopExtraFare ?? 0).toLocaleString()} RWF`;
  else if (st === 'DECLINED') note = t('Your driver could not add this stop');
  else if (st === 'DONE') note = (trip.stopWaitFee ?? 0) > 0 ? `${t('Waiting at stop')}: +${(trip.stopWaitFee ?? 0).toLocaleString()} RWF` : t('Stop completed');
  else if (st === 'ARRIVED') {
    const elapsed = trip.stopArrivedAt ? Math.max(0, Math.floor((now - new Date(trip.stopArrivedAt).getTime()) / 1000)) : 0;
    const free = freeMinutes * 60;
    const fmt = (x: number) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
    note = elapsed < free ? `${t('Free waiting time')}: ${fmt(free - elapsed)}` : `${t('Paid waiting')}: ${fmt(elapsed - free)}`;
  }
  return (
    <div>
      <p className="text-sm font-semibold leading-snug text-gray-900">{trip.stopAddress}</p>
      <p className={`mt-0.5 text-xs font-semibold ${st === 'DECLINED' ? 'text-red-600' : 'text-zana-primary'}`}>{note}</p>
      {st === 'REQUESTED' && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => { setBusy(true); try { await cancelStopRequest(trip.id); onChanged(); } finally { setBusy(false); } }}
          className="mt-1 text-xs font-bold text-gray-600 underline"
        >
          {t('Cancel stop request')}
        </button>
      )}
    </div>
  );
}

export function RouteAndPaymentCards({ trip, onAddStop, onChanged, freeStopMinutes = 5 }: { trip: ApiTrip; onAddStop: () => void; onChanged: () => void; freeStopMinutes?: number }) {
  const { t } = useLang();
  const method = (trip as any).paymentMethod as string | undefined;
  const fare = (trip as any).customerPayableFare ?? trip.estimatedFare;
  const showStopRow = !!trip.stopStatus && !['CANCELLED', 'SKIPPED'].includes(trip.stopStatus);
  return (
    <>
      <section className="mt-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
        <h3 className="mb-4 text-xl font-black text-gray-900">{t('Route')}</h3>
        <div className="flex gap-4">
          <div className="flex flex-col items-center py-1" aria-hidden>
            <span className="h-4 w-4 rounded-full border-4 border-zana-primary bg-white" />
            <span className="my-1 w-0.5 flex-1 bg-zana-primary/40" />
            {showStopRow && (<><span className="h-3 w-3 rounded-sm bg-zana-primary" /><span className="my-1 w-0.5 flex-1 bg-zana-primary/40" /></>)}
            <span className="h-4 w-4 rounded-full bg-gray-900" />
          </div>
          <div className="flex-1 space-y-5">
            <p className="text-sm font-semibold leading-snug text-gray-900">{trip.pickupAddress}</p>
            {showStopRow && <StopRow trip={trip} freeMinutes={freeStopMinutes} onChanged={onChanged} />}
            <p className="text-sm font-semibold leading-snug text-gray-900">{trip.destinationAddress}</p>
          </div>
        </div>
        {canAddStop(trip) && (
          <button type="button" onClick={onAddStop} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-gray-100 px-4 py-3 text-sm font-bold text-gray-900 active:scale-[0.98]">
            <Plus size={16} /> {t('Add stop')}
          </button>
        )}
      </section>
      <section className="mt-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
        <h3 className="text-xl font-black text-gray-900">{t('Payment method')}</h3>
        <p className="mt-2 text-sm text-gray-500">{t('Category')}: {t(CATEGORY[trip.serviceType] ?? trip.serviceType)}</p>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-base font-semibold text-gray-900">{t(METHOD[(method ?? 'CASH').toUpperCase()] ?? 'Cash')}</span>
          <span className="text-lg font-black text-gray-900">{fare.toLocaleString()} RWF</span>
        </div>
      </section>
    </>
  );
}

// Search for the stop, see the extra price, then send it to the driver.
export function AddStopSheet({ trip, onClose, onRequested }: { trip: ApiTrip; onClose: () => void; onRequested: () => void }) {
  const { t } = useLang();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<{ lat: number; lng: number; address: string } | null>(null);
  const [quote, setQuote] = useState<StopQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (picked) return;
    if (debounce.current) clearTimeout(debounce.current);
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    debounce.current = setTimeout(async () => {
      try { setResults(await searchPlaces(q, { lat: trip.pickupLat, lng: trip.pickupLng })); } catch { setResults([]); } finally { setSearching(false); }
    }, 300);
    return () => { if (debounce.current) clearTimeout(debounce.current); };
  }, [query, picked, trip.pickupLat, trip.pickupLng]);

  const choose = async (s: PlaceSuggestion) => {
    setError(''); setBusy(true);
    try {
      const p = await getPlaceCoordinates(s.placeId);
      if (!p) { setError(t("Couldn't load that location. Try another result.")); return; }
      const stop = { lat: p.lat, lng: p.lng, address: p.address || s.primaryText };
      setPicked(stop);
      setQuote(await quoteStop(trip.id, stop));
    } catch (e: any) {
      setPicked(null); setQuote(null);
      setError(e?.message || t('Could not price this stop. Try again.'));
    } finally { setBusy(false); }
  };

  const send = async () => {
    if (!picked || !quote) return;
    setBusy(true); setError('');
    try {
      await requestStop(trip.id, { ...picked, expectedExtra: quote.extraFare });
      onRequested(); onClose();
    } catch (e: any) {
      // The price moved while the rider was deciding: show the new one and let them confirm again.
      if (/price for this stop changed/i.test(String(e?.message))) {
        try { setQuote(await quoteStop(trip.id, picked)); } catch { /* keep the old figure; the error below tells them */ }
        setError(t('The price changed. Please check it and confirm again.'));
      } else setError(e?.message || t('Could not send your stop. Try again.'));
    } finally { setBusy(false); }
  };

  return (
    <Sheet title={t('Add a stop')} onClose={onClose}>
      {!picked ? (
        <>
          <div className="flex items-center gap-2 rounded-2xl bg-gray-100 px-4 py-3">
            <Search size={16} className="text-gray-500" />
            <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Search a place')} className="flex-1 bg-transparent text-base outline-none" aria-label={t('Search a place')} />
            {(searching || busy) && <Loader2 size={16} className="animate-spin text-zana-primary" />}
          </div>
          <ul className="mt-2 max-h-64 overflow-y-auto">
            {results.map(r => (
              <li key={r.placeId}>
                <button type="button" onClick={() => choose(r)} className="flex w-full items-start gap-3 rounded-xl p-3 text-left active:bg-gray-50">
                  <MapPin size={18} className="mt-0.5 shrink-0 text-gray-500" />
                  <span><span className="block text-sm font-semibold text-gray-900">{r.primaryText}</span><span className="block text-xs text-gray-500">{r.secondaryText}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="text-sm font-semibold text-gray-900">{picked.address}</p>
          {quote ? (
            <div className="mt-3 rounded-2xl bg-gray-50 p-4 text-sm text-gray-700">
              <div className="flex justify-between"><span>{t('Extra fare for this stop')}</span><b className="text-gray-900">+{quote.extraFare.toLocaleString()} RWF</b></div>
              <div className="mt-1 flex justify-between"><span>{t('New total fare')}</span><b className="text-gray-900">{quote.newFare.toLocaleString()} RWF</b></div>
              <p className="mt-3 text-xs text-gray-500">
                {quote.freeMinutes} {t('minutes of waiting at the stop are free. After that,')} {quote.perMinute.toLocaleString()} RWF {t('per minute is added.')} {t('Your driver must accept the stop first.')}
              </p>
            </div>
          ) : null}
          <div className="mt-4 flex gap-3">
            <button type="button" onClick={() => { setPicked(null); setQuote(null); setError(''); }} className="flex-1 rounded-full bg-gray-100 py-3.5 text-base font-bold text-gray-900">{t('Change')}</button>
            <button type="button" disabled={busy || !quote} onClick={send} className="flex-1 rounded-full bg-zana-primary py-3.5 text-base font-bold text-white disabled:opacity-50">
              {busy ? <Loader2 size={18} className="mx-auto animate-spin" /> : t('Send to driver')}
            </button>
          </div>
        </>
      )}
      {error && <p className="mt-3 text-sm font-semibold text-red-600">{error}</p>}
    </Sheet>
  );
}

// "Invite a friend": opens the phone's share sheet. There is no referral reward yet, so none is promised.
export function InviteFriendButton() {
  const { t } = useLang();
  const share = async () => {
    const data = { title: 'Zana', text: t('I use Zana for rides and deliveries in Kigali. Try it:'), url: 'https://zanaride.rw' };
    try {
      if (navigator.share) await navigator.share(data);
      else await navigator.clipboard.writeText(`${data.text} ${data.url}`);
    } catch { /* the person closed the share sheet */ }
  };
  return (
    <button type="button" onClick={share} className="flex w-full items-center justify-center gap-2 rounded-full bg-gray-100 px-4 py-3.5 text-base font-bold text-gray-900 active:scale-[0.98]">
      <Heart size={18} fill="currentColor" /> {t('Invite a friend')}
    </button>
  );
}

// Shown while heading to an airport. It does not track flights; it simply takes you to scheduling.
export function AirportReturnCard({ onSchedule, onDismiss }: { onSchedule: () => void; onDismiss: () => void }) {
  const { t } = useLang();
  return (
    <div className="mt-3 flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-zana-primary text-white"><CalendarClock size={22} /></span>
      <button type="button" onClick={onSchedule} className="flex-1 text-left">
        <p className="text-base font-black text-gray-900">{t('Need a ride when you return?')}</p>
        <p className="text-sm text-gray-600">{t('Schedule your ride home for when you land')}</p>
      </button>
      <button type="button" onClick={onDismiss} aria-label={t('Dismiss')} className="p-1 text-gray-500"><X size={18} /></button>
    </div>
  );
}

const CANCEL_REASONS = [
  'Driver is too far or taking too long',
  'Driver asked me to cancel',
  'Changed my plans',
  'Booked by mistake',
  'Found another ride',
  'Other',
];

// Asks why before cancelling. The reason is kept so Zana can fix recurring problems; it can be skipped.
export function CancelReasonSheet({ onClose, onConfirm, late }: { onClose: () => void; onConfirm: (reason?: string) => Promise<void> | void; late: boolean }) {
  const { t } = useLang();
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (r?: string) => { setBusy(true); try { await onConfirm(r); } finally { setBusy(false); } };
  return (
    <Sheet title={t('Why are you cancelling?')} onClose={onClose}>
      {late && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">{t('Your driver is already on the way. Cancelling again and again after a driver is on the way can stop you from requesting rides for a day.')}</p>}
      <div className="flex flex-wrap gap-2">
        {CANCEL_REASONS.map(r => (
          <button key={r} type="button" onClick={() => setReason(r)} className={`rounded-full px-4 py-2 text-sm font-semibold ${reason === r ? 'bg-zana-primary text-white' : 'bg-gray-100 text-gray-800'}`}>{t(r)}</button>
        ))}
      </div>
      <div className="mt-5 flex gap-3">
        <button type="button" onClick={onClose} className="flex-1 rounded-full bg-gray-100 py-3.5 text-base font-bold text-gray-900">{t('Keep my ride')}</button>
        <button type="button" disabled={busy} onClick={() => go(reason ?? undefined)} className="flex-1 rounded-full bg-red-600 py-3.5 text-base font-bold text-white disabled:opacity-50">
          {busy ? <Loader2 size={18} className="mx-auto animate-spin" /> : t('Cancel ride')}
        </button>
      </div>
    </Sheet>
  );
}
