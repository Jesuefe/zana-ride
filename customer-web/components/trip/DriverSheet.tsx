'use client';

import { useState } from 'react';
import { ChevronRight, MessageCircle, PhoneCall, Star, UserRound, X, ArrowLeft, Crown, Medal, ShieldCheck } from 'lucide-react';
import { useLang } from '../../lib/LangContext';
import CarArt from './CarArt';
import DriverAvatar from './DriverAvatar';

// What the trip API already returns about the assigned driver (no new endpoint needed).
export type SheetDriver = {
  photoUrl?: string | null;
  rating: number;
  totalTrips?: number | null;
  createdAt?: string | null;
  vehicle: string;
  plate: string;
  user: { firstName: string | null };
};

const monthsSince = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(iso); if (Number.isNaN(+d)) return null;
  const m = (Date.now() - +d) / (30.44 * 86_400_000);
  return Math.max(0, Math.floor(m));
};

// Milestones the driver has earned so far, from numbers we already have.
export function driverBadges(trips: number, rating: number): { icon: 'crown' | 'medal' | 'shield'; label: string }[] {
  const out: { icon: 'crown' | 'medal' | 'shield'; label: string }[] = [];
  if (trips >= 1000) out.push({ icon: 'crown', label: '1,000 trips' });
  else if (trips >= 500) out.push({ icon: 'crown', label: '500 trips' });
  else if (trips >= 100) out.push({ icon: 'medal', label: '100 trips' });
  if (trips >= 50 && rating >= 4.8) out.push({ icon: 'shield', label: 'Top rated' });
  return out;
}

function Avatar({ url, size }: { url?: string | null; size: number }) {
  return url
    ? <img src={url} alt="" style={{ width: size, height: size }} className="rounded-full object-cover border-2 border-white shadow" />
    : <DriverAvatar size={size} />;
}

export default function DriverSheet({ driver, serviceType, onClose, onChat, onCall }: { driver: SheetDriver; serviceType?: string | null; onClose: () => void; onChat: () => void; onCall: () => void }) {
  const { t } = useLang();
  const [view, setView] = useState<'details' | 'profile'>('details');
  const name = driver.user.firstName ?? t('Your driver');
  const trips = driver.totalTrips ?? 0;
  const months = monthsSince(driver.createdAt);
  const badges = driverBadges(trips, driver.rating);

  return (
    <div className="fixed inset-0 z-[110] flex items-end bg-black/40" onClick={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label={t('Driver details')} onClick={e => e.stopPropagation()} className="w-full max-h-[88vh] overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 shadow-2xl">
        {view === 'details' ? (
          <>
            <div className="mb-3 flex items-start justify-between">
              <h2 className="text-xl font-black text-gray-900">{t('Driver details')}</h2>
              <button type="button" onClick={onClose} aria-label={t('Close')} className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100"><X size={16} /></button>
            </div>
            <div className="flex flex-col items-center">
              <div className="relative flex items-end">
                <div className="relative z-10 -mr-9 shrink-0"><Avatar url={driver.photoUrl} size={88} /></div>
                <CarArt serviceType={serviceType} driver={driver as any} width={190} className="mb-1" />
              </div>
              <span className="relative z-20 -mt-4 -ml-[154px] flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-sm font-bold shadow"><Star size={13} className="fill-zana-secondary text-zana-secondary" /> {driver.rating.toFixed(2)}</span>
              <p className="mt-3 text-3xl font-black tracking-widest text-gray-900">{driver.plate}</p>
              <p className="text-sm text-zana-muted">{name} · {driver.vehicle}</p>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => { onClose(); onChat(); }} className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gray-100 py-3.5 text-sm font-bold text-gray-900 active:scale-95"><MessageCircle size={18} /> {t('Message')}</button>
              <button type="button" onClick={() => { onClose(); onCall(); }} aria-label={t('Call driver in-app')} className="flex w-16 items-center justify-center rounded-2xl bg-gray-100 text-gray-900 active:scale-95"><PhoneCall size={18} /></button>
            </div>
            <button type="button" onClick={() => setView('profile')} className="mt-4 flex w-full items-center gap-3 rounded-2xl border border-gray-100 p-3 text-left active:bg-gray-50">
              <UserRound size={22} className="text-gray-700" />
              <span className="flex-1"><span className="block text-sm font-bold text-gray-900">{t('Driver profile')}</span><span className="block text-xs text-zana-muted">{t('Get to know')} {name}</span></span>
              <ChevronRight size={18} className="text-gray-400" />
            </button>
            <button type="button" onClick={onClose} className="mt-3 w-full rounded-2xl bg-gray-900 py-3.5 text-sm font-bold text-white">{t('Close')}</button>
          </>
        ) : (
          <>
            <div className="mb-4 flex items-center justify-between">
              <button type="button" onClick={() => setView('details')} aria-label={t('Back')} className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100"><ArrowLeft size={16} /></button>
              <button type="button" onClick={onClose} aria-label={t('Close')} className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100"><X size={16} /></button>
            </div>
            <div className="flex flex-col items-center">
              <Avatar url={driver.photoUrl} size={104} />
              <h2 className="mt-3 text-2xl font-black text-gray-900">{name}</h2>
              <p className="flex items-center gap-1.5 text-sm text-zana-muted"><ShieldCheck size={15} className="text-zana-primary" /> {t('Verified Zana driver')}</p>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-gray-50 p-3"><p className="text-xl font-black text-gray-900">{trips.toLocaleString()}</p><p className="text-xs text-zana-muted">{t('Trips')}</p></div>
              <div className="rounded-2xl bg-gray-50 p-3"><p className="flex items-center justify-center gap-1 text-xl font-black text-gray-900">{driver.rating.toFixed(2)} <Star size={14} className="fill-zana-secondary text-zana-secondary" /></p><p className="text-xs text-zana-muted">{t('Rating')}</p></div>
              <div className="rounded-2xl bg-gray-50 p-3"><p className="text-xl font-black text-gray-900">{months ?? '–'}</p><p className="text-xs text-zana-muted">{t('Months')}</p></div>
            </div>
            <h3 className="mt-6 text-lg font-black text-gray-900">{t('Achievements')}</h3>
            {badges.length === 0 ? (
              <p className="mt-2 text-sm text-zana-muted">{t('New achievements appear as this driver completes more trips.')}</p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-4">
                {badges.map(b => (
                  <div key={b.label} className="flex w-24 flex-col items-center gap-2 text-center">
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-zana-primary-light text-zana-primary">
                      {b.icon === 'crown' ? <Crown size={28} /> : b.icon === 'medal' ? <Medal size={28} /> : <ShieldCheck size={28} />}
                    </span>
                    <span className="text-xs font-semibold text-gray-800">{t(b.label)}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
