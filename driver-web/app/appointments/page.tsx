'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, MessageCircle, Phone, Plane, Users, Briefcase, Check, X } from 'lucide-react';
import ChatPanel from '../../components/ChatPanel';
import VoiceCall from '../../components/VoiceCall';
import DriverBottomNav from '../../components/DriverBottomNav';
import { useLang } from '../../lib/LangContext';
import {
  AirportHome, AirportOffer, AirportAppointment, getAirportHome, setAirportOpen,
  acceptAirportOffer, declineAirportOffer, cancelAirportRide, confirmStillOn, completeAirportRide,
} from '../../lib/airport';

const when = (d: string) => new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const dirLabel = (d: string) => (d === 'TO_AIRPORT' ? 'To the airport' : 'From the airport');

function OfferCard({ o, busy, onAccept, onDecline }: { o: AirportOffer; busy: boolean; onAccept: () => void; onDecline: () => void }) {
  const { dt } = useLang();
  const [left, setLeft] = useState(() => Math.max(0, Math.round((new Date(o.expiresAt).getTime() - Date.now()) / 1000)));
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, Math.round((new Date(o.expiresAt).getTime() - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [o.expiresAt]);
  return (
    <div className="overflow-hidden rounded-3xl border-2 border-zana-primary bg-white">
      <div className="flex items-center justify-between bg-zana-primary px-4 py-2.5 text-sm font-extrabold text-white">
        <span>{dt('New airport ride')}</span>
        <span className="tabular-nums">{dt('Answer in')} {clock(left)}</span>
      </div>
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg font-black text-gray-900">{when(o.startAt)}</p>
            <p className="mt-0.5 text-xs font-semibold text-gray-500">{dt(dirLabel(o.direction))}</p>
          </div>
          <div className="text-right"><p className="text-[10px] font-bold tracking-widest text-gray-400">{dt('YOU EARN')}</p><p className="text-lg font-black text-zana-primary">{rwf(o.earn)}</p></div>
        </div>
        <p className="mt-3 text-sm font-semibold text-gray-800">{o.pickupAddress}</p>
        <p className="text-sm text-gray-500">{dt('to')} {o.dropoffAddress}</p>
        <p className="mt-2 flex items-center gap-3 text-xs text-gray-500"><span className="inline-flex items-center gap-1"><Users size={13} />{o.passengers}</span><span className="inline-flex items-center gap-1"><Briefcase size={13} />{o.bags}</span></p>
        <div className="mt-4 flex gap-2.5">
          <button disabled={busy} onClick={onDecline} className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-gray-200 py-3 text-sm font-extrabold text-gray-800 disabled:opacity-50"><X size={15} />{dt('Cancel')}</button>
          <button disabled={busy || left === 0} onClick={onAccept} className="flex flex-[1.5] items-center justify-center gap-1.5 rounded-full bg-zana-primary py-3 text-sm font-extrabold text-white disabled:opacity-50"><Check size={15} />{dt('Accept ride')}</button>
        </div>
      </div>
    </div>
  );
}

function Appointment({ a, busy, onStillOn, onCancel, onComplete, onChat, onCall }: { a: AirportAppointment; busy: boolean; onStillOn: () => void; onCancel: () => void; onComplete: () => void; onChat: () => void; onCall: () => void }) {
  const { dt } = useLang();
  const hoursLeft = (new Date(a.startAt).getTime() - Date.now()) / 3_600_000;
  const needsConfirm = a.status === 'PAID' && !a.stillOnAt && hoursLeft <= 2.5 && hoursLeft > 0;
  const canComplete = a.status === 'PAID' && hoursLeft <= 1;
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-black text-gray-900">{when(a.startAt)}</p>
          <p className="text-xs text-gray-500">{dt(dirLabel(a.direction))} · {a.rider.name}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${a.status === 'PAID' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{a.status === 'PAID' ? dt('Confirmed') : dt('Waiting for rider to pay')}</span>
      </div>
      <p className="mt-2 text-sm text-gray-800">{a.pickupAddress}</p>
      <p className="text-sm text-gray-500">{dt('to')} {a.dropoffAddress}</p>
      {a.flightNo && <p className="mt-1 flex items-center gap-1 text-xs text-gray-500"><Plane size={12} />{a.flightNo}</p>}
      <p className="mt-2 text-xs font-bold text-zana-primary">{dt('You earn')} {rwf(a.earn)}</p>

      {needsConfirm && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm font-bold text-amber-900">{dt('Still on for this ride?')}</p>
          <div className="mt-2 flex gap-2">
            <button disabled={busy} onClick={onStillOn} className="flex-1 rounded-full bg-zana-primary py-2.5 text-sm font-extrabold text-white disabled:opacity-50">{dt('Yes, I am on')}</button>
            <button disabled={busy} onClick={onCancel} className="flex-1 rounded-full border border-gray-300 bg-white py-2.5 text-sm font-extrabold text-gray-800 disabled:opacity-50">{dt('No, I cannot')}</button>
          </div>
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <button onClick={onChat} aria-label={dt('Chat')} className="flex items-center justify-center gap-1.5 rounded-full border border-gray-200 px-4 py-2.5 text-sm font-bold text-gray-800"><MessageCircle size={14} />{dt('Chat')}</button>
        <button onClick={onCall} aria-label={dt('Call')} className="flex items-center justify-center gap-1.5 rounded-full border border-gray-200 px-4 py-2.5 text-sm font-bold text-gray-800"><Phone size={14} />{dt('Call')}</button>
        {canComplete && <button disabled={busy} onClick={onComplete} className="flex-1 rounded-full bg-zana-primary py-2.5 text-sm font-extrabold text-white disabled:opacity-50">{dt('Complete ride')}</button>}
        {!needsConfirm && !canComplete && <button disabled={busy} onClick={onCancel} className="flex-1 rounded-full border border-gray-200 py-2.5 text-sm font-bold text-gray-600 disabled:opacity-50">{dt('I cannot make it')}</button>}
      </div>
    </div>
  );
}

export default function AppointmentsPage() {
  const router = useRouter();
  const { dt } = useLang();
  const [home, setHome] = useState<AirportHome | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [chatFor, setChatFor] = useState<string | null>(null);
  const [callFor, setCallFor] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(() => { getAirportHome().then(h => { setHome(h); setErr(''); }).catch(e => setErr(String(e?.message ?? '').includes('NOT_AN_AIRPORT_DRIVER') ? 'NOT_AIRPORT' : 'Could not load')); }, []);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (err === 'NOT_AIRPORT') router.replace('/'); }, [err, router]);

  const act = async (fn: () => Promise<AirportHome>) => {
    setBusy(true); setErr('');
    try { setHome(await fn()); } catch (e: any) { setErr(String(e?.message ?? 'That did not work').replace(/_/g, ' ').toLowerCase()); load(); } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-28">
      <div className="px-4 pb-3 pt-14">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5"><div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-zana-primary-light text-zana-primary"><CalendarClock size={20} /></div><h1 className="text-xl font-black text-gray-900">{dt('Appointments')}</h1></div>
          {home && (
            <button role="switch" aria-checked={home.open} aria-label={dt('Open for airport requests')} disabled={busy} onClick={() => act(async () => { await setAirportOpen(!home.open); return { ...home, open: !home.open }; })}
              className={`relative h-8 w-14 rounded-full transition ${home.open ? 'bg-zana-primary' : 'bg-gray-300'}`}>
              <span className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-all ${home.open ? 'left-7' : 'left-1'}`} />
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-gray-500">{home?.open === false ? dt('You are not getting new airport requests.') : dt('Airport rides booked ahead. You have 30 minutes to answer each request.')}</p>
      </div>

      {err && err !== 'NOT_AIRPORT' && <p role="alert" className="mx-4 mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{err}</p>}

      <div className="space-y-3 px-4">
        {home?.offers.map(o => (
          <OfferCard key={o.offerId} o={o} busy={busy} onAccept={() => act(() => acceptAirportOffer(o.offerId))} onDecline={() => act(() => declineAirportOffer(o.offerId))} />
        ))}
        {home?.offers.length ? <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{dt('If you do not answer, Zana may call you. Please accept the ride, or cancel if you are not available.')}</p> : null}

        <h2 className="pt-2 text-[11px] font-black uppercase tracking-widest text-gray-500">{dt('Your schedule')}</h2>
        {home && home.appointments.length === 0 && <p className="rounded-2xl border border-dashed border-gray-200 bg-white p-5 text-center text-sm text-gray-500">{dt('No airport rides booked yet. New requests show up here.')}</p>}
        {home?.appointments.map(a => (
          <Appointment key={a.bookingId} a={a} busy={busy}
            onStillOn={() => act(() => confirmStillOn(a.bookingId))}
            onCancel={() => { if (window.confirm(dt('Cancel this airport ride? We will find another driver.'))) act(() => cancelAirportRide(a.bookingId)); }}
            onChat={() => setChatFor(a.bookingId)}
            onCall={() => setCallFor({ id: a.bookingId, name: a.rider.name })}
            onComplete={() => act(() => completeAirportRide(a.bookingId))} />
        ))}
        {!home && !err && <p className="py-10 text-center text-sm text-gray-400">{dt('Loading…')}</p>}
      </div>
      {chatFor && <ChatPanel context="airport" contextId={chatFor} onClose={() => setChatFor(null)} />}
      {callFor && <VoiceCall airportId={callFor.id} participantLabel={callFor.name} onClose={() => setCallFor(null)} />}
      <DriverBottomNav />
    </div>
  );
}
