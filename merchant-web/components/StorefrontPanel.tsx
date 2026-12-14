'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Star, Store, Clock3, MapPin, ChevronRight, AlertTriangle } from 'lucide-react';
import { useLang } from '../lib/LangContext';
import {
  ApiMerchant, OpeningHours, MyReviews, MyBranch,
  setShopOpen, setShopHours, fetchMyReviews, fetchMyBranches, fetchMyProducts,
} from '../lib/api/merchant';

const DAYS = [
  { k: '1', label: 'Mon' }, { k: '2', label: 'Tue' }, { k: '3', label: 'Wed' },
  { k: '4', label: 'Thu' }, { k: '5', label: 'Fri' }, { k: '6', label: 'Sat' }, { k: '0', label: 'Sun' },
];
const DEFAULT_DAY = { open: '08:00', close: '20:00' };

// Everything customers see about the shop's availability, in one card:
// open/closed switch, weekly hours, rating, verification status, outlets and low stock.
export default function StorefrontPanel({ merchant }: { merchant: ApiMerchant }) {
  const { t } = useLang();
  const [isOpen, setIsOpen] = useState(merchant.isOpen !== false);
  const [hours, setHours] = useState<OpeningHours | null>(merchant.openingHours ?? null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<OpeningHours>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [reviews, setReviews] = useState<MyReviews | null>(null);
  const [branches, setBranches] = useState<MyBranch[]>([]);
  const [lowStock, setLowStock] = useState<{ out: number; low: number }>({ out: 0, low: 0 });

  useEffect(() => {
    fetchMyReviews().then(setReviews).catch(() => {});
    fetchMyBranches().then(setBranches).catch(() => {});
    fetchMyProducts().then(ps => {
      const live = ps.filter(p => p.status === 'APPROVED');
      setLowStock({ out: live.filter(p => p.stock <= 0 || !p.available).length, low: live.filter(p => p.stock > 0 && p.stock <= 3).length });
    }).catch(() => {});
  }, []);

  const toggleOpen = async () => {
    const next = !isOpen;
    setBusy(true); setNote('');
    try { await setShopOpen(next); setIsOpen(next); }
    catch (e: any) { setNote(e?.message ?? 'Could not change your shop status.'); }
    finally { setBusy(false); }
  };

  const startEdit = () => {
    const d: OpeningHours = {};
    for (const { k } of DAYS) d[k] = hours ? (hours[k] ?? null) : { ...DEFAULT_DAY };
    setDraft(d); setEditing(true);
  };

  const saveHours = async (clear = false) => {
    setBusy(true); setNote('');
    try {
      const value = clear ? null : draft;
      if (value) for (const v of Object.values(value)) if (v && v.open === v.close) { /* 24h is allowed */ }
      await setShopHours(value);
      setHours(value); setEditing(false);
    } catch (e: any) { setNote(e?.message ?? 'Could not save your hours.'); }
    finally { setBusy(false); }
  };

  const loc = merchant.locationStatus ?? 'UNSET';

  return (
    <div className="mb-4 space-y-3">
      {/* Open / closed */}
      <div className={`rounded-2xl p-4 shadow-sm ${isOpen ? 'bg-white' : 'bg-gray-100'}`}>
        <div className="flex items-center gap-3">
          <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${isOpen ? 'bg-zana-primary-light text-zana-primary' : 'bg-gray-200 text-gray-500'}`}><Store size={18} /></div>
          <div className="flex-1">
            <p className="text-sm font-bold text-gray-900">{isOpen ? t('Your shop is open') : t('Your shop is closed')}</p>
            <p className="text-xs text-gray-500">{isOpen ? t('Customers can place orders.') : t('Customers cannot order until you open.')}</p>
          </div>
          <button onClick={toggleOpen} disabled={busy} role="switch" aria-checked={isOpen}
            className={`relative h-7 w-12 rounded-full transition-colors disabled:opacity-60 ${isOpen ? 'bg-zana-primary' : 'bg-gray-300'}`}>
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${isOpen ? 'left-[22px]' : 'left-0.5'}`} />
          </button>
        </div>

        <button onClick={editing ? () => setEditing(false) : startEdit} className="mt-3 flex w-full items-center justify-between rounded-xl bg-gray-50 px-3 py-2.5 text-left">
          <span className="flex items-center gap-2 text-xs font-semibold text-gray-700"><Clock3 size={14} />{hours ? t('Opening hours are set') : t('Always open — set opening hours')}</span>
          <ChevronRight size={14} className="text-gray-400" />
        </button>

        {editing && (
          <div className="mt-3 space-y-2">
            {DAYS.map(({ k, label }) => {
              const v = draft[k];
              return (
                <div key={k} className="flex items-center gap-2 text-xs">
                  <span className="w-9 font-bold text-gray-700">{t(label)}</span>
                  <label className="flex items-center gap-1 text-gray-500">
                    <input type="checkbox" checked={!!v} onChange={e => setDraft(d => ({ ...d, [k]: e.target.checked ? { ...DEFAULT_DAY } : null }))} />
                    {t('Open')}
                  </label>
                  {v ? (
                    <>
                      <input type="time" value={v.open} onChange={e => setDraft(d => ({ ...d, [k]: { ...(d[k] as any), open: e.target.value } }))} className="rounded-lg border border-gray-200 px-2 py-1" />
                      <span>–</span>
                      <input type="time" value={v.close} onChange={e => setDraft(d => ({ ...d, [k]: { ...(d[k] as any), close: e.target.value } }))} className="rounded-lg border border-gray-200 px-2 py-1" />
                    </>
                  ) : <span className="text-gray-400">{t('Closed')}</span>}
                </div>
              );
            })}
            <p className="text-[11px] text-gray-400">{t('Times are Kigali time. A closing time earlier than opening means the shop closes after midnight.')}</p>
            <div className="flex gap-2 pt-1">
              <button onClick={() => saveHours(false)} disabled={busy} className="flex-1 rounded-xl bg-zana-primary py-2.5 text-sm font-bold text-white disabled:opacity-50">{t('Save hours')}</button>
              <button onClick={() => saveHours(true)} disabled={busy} className="rounded-xl border border-gray-200 px-3 py-2.5 text-sm font-semibold text-gray-600 disabled:opacity-50">{t('Always open')}</button>
            </div>
          </div>
        )}
        {note && <p className="mt-2 text-xs text-red-600">{note}</p>}
      </div>

      {/* Rating */}
      <Link href="/reviews" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50"><Star size={18} className="fill-amber-400 text-amber-400" /></div>
        <div className="flex-1">
          <p className="text-sm font-bold text-gray-900">{t('Ratings & reviews')}</p>
          <p className="text-xs text-gray-500">
            {reviews && reviews.count > 0 ? `${reviews.average?.toFixed(1)} ★ · ${reviews.count} ${t(reviews.count === 1 ? 'review' : 'reviews')}` : t('No ratings yet')}
          </p>
        </div>
        <ChevronRight size={16} className="text-gray-400" />
      </Link>

      {/* Location verification */}
      <div className={`flex items-start gap-3 rounded-2xl p-4 ${loc === 'VERIFIED' ? 'bg-zana-primary-light' : 'border border-amber-200 bg-amber-50'}`}>
        <MapPin size={18} className={loc === 'VERIFIED' ? 'text-zana-primary' : 'text-amber-600'} />
        <div className="flex-1">
          <p className="text-sm font-bold text-gray-900">
            {loc === 'VERIFIED' ? t('Location verified') : loc === 'PENDING_VERIFICATION' ? t('Location waiting for Zana to verify') : loc === 'REJECTED' ? t('Location not approved') : t('Location not set')}
          </p>
          <p className="mt-0.5 text-xs text-gray-600">
            {loc === 'VERIFIED' ? t('You appear in “Near you” for customers close to your shop.')
              : loc === 'PENDING_VERIFICATION' ? t('Until Zana confirms your address you will not appear in “Near you”. You can still receive orders.')
              : loc === 'REJECTED' ? `${merchant.locationRejectionReason ?? ''} ${t('Set your shop location again so Zana can review it.')}`
              : t('Set your location below so Zana can verify it.')}
          </p>
        </div>
      </div>

      {/* Outlets */}
      {branches.length > 0 && (
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">{t('Your outlets')}</p>
          {branches.map(b => (
            <div key={b.id} className="flex items-center justify-between border-t border-gray-50 py-2 first:border-0">
              <div><p className="text-sm font-semibold text-gray-900">{b.name}</p><p className="text-[11px] text-gray-500">{b.address ?? t('No address')}</p></div>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${b.lat != null ? 'bg-zana-primary-light text-zana-primary' : 'bg-gray-100 text-gray-500'}`}>{b.lat != null ? t('On map') : t('No location')}</span>
            </div>
          ))}
          <p className="mt-2 text-[11px] text-gray-400">{t('Outlets are added by Zana. Contact support to add another.')}</p>
        </div>
      )}

      {/* Stock alerts */}
      {(lowStock.out > 0 || lowStock.low > 0) && (
        <Link href="/products" className="flex items-center gap-3 rounded-2xl border border-red-100 bg-red-50 p-4">
          <AlertTriangle size={18} className="text-red-500" />
          <div className="flex-1">
            <p className="text-sm font-bold text-red-700">{t('Stock needs attention')}</p>
            <p className="text-xs text-red-600">{lowStock.out > 0 && `${lowStock.out} ${t('out of stock')}`}{lowStock.out > 0 && lowStock.low > 0 && ' · '}{lowStock.low > 0 && `${lowStock.low} ${t('running low')}`}</p>
          </div>
          <ChevronRight size={16} className="text-red-300" />
        </Link>
      )}
    </div>
  );
}
