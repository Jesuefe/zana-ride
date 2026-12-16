'use client';

import { ReactNode } from 'react';
import { CalendarClock, Heart, MessageCircle, PhoneCall, X } from 'lucide-react';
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
    <div className="fixed inset-0 z-[70] flex items-end bg-black/40" onClick={onClose} role="presentation">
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
export function ContactDriverSheet({ onClose, onChat, onCall }: { onClose: () => void; onChat: () => void; onCall: () => void }) {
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
      </div>
      <p className="mt-2 text-center text-xs text-gray-500">{t('Calls go through the Zana app, so your number stays private.')}</p>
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

export function RouteAndPaymentCards({ pickup, destination, method, category, fare }: { pickup: string; destination: string; method?: string; category?: string; fare: number }) {
  const { t } = useLang();
  return (
    <>
      <section className="mt-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
        <h3 className="mb-4 text-xl font-black text-gray-900">{t('Route')}</h3>
        <div className="flex gap-4">
          <div className="flex flex-col items-center py-1" aria-hidden>
            <span className="h-4 w-4 rounded-full border-4 border-zana-primary bg-white" />
            <span className="my-1 w-0.5 flex-1 bg-zana-primary/40" />
            <span className="h-4 w-4 rounded-full bg-gray-900" />
          </div>
          <div className="flex-1 space-y-5">
            <p className="text-sm font-semibold leading-snug text-gray-900">{pickup}</p>
            <p className="text-sm font-semibold leading-snug text-gray-900">{destination}</p>
          </div>
        </div>
      </section>
      <section className="mt-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
        <h3 className="text-xl font-black text-gray-900">{t('Payment method')}</h3>
        {category && <p className="mt-2 text-sm text-gray-500">{t('Category')}: {t(CATEGORY[category] ?? category)}</p>}
        <div className="mt-3 flex items-center justify-between">
          <span className="text-base font-semibold text-gray-900">{t(METHOD[(method ?? 'CASH').toUpperCase()] ?? 'Cash')}</span>
          <span className="text-lg font-black text-gray-900">{fare.toLocaleString()} RWF</span>
        </div>
      </section>
    </>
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
