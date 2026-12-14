'use client';

import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { api } from '../lib/api/client';
import { useLang } from '../lib/LangContext';

type Pending = { orderId: string; merchantId: string; businessName: string; branch?: string | null; logoUrl?: string | null; items: string[] };

const SNOOZE_KEY = 'zana-rate-snooze';
const SKIP_KEY = 'zana-rate-skipped';
const SNOOZE_MS = 6 * 60 * 60 * 1000;

const readJson = (key: string): Record<string, number> | string[] | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
};

// When the app opens, ask the customer to rate the last restaurant they ordered from, unless they
// already did, tapped Cancel for that order, or asked to be reminded later.
export default function RatePrompt() {
  const { t } = useLang();
  const [pending, setPending] = useState<Pending | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.get<Pending | null>('/orders/rating-pending')
      .then(p => {
        if (cancelled || !p?.orderId) return;
        const skipped = (readJson(SKIP_KEY) as string[] | null) ?? [];
        if (skipped.includes(p.orderId)) return;
        const snoozed = (readJson(SNOOZE_KEY) as Record<string, number> | null) ?? {};
        if ((snoozed[p.orderId] ?? 0) > Date.now()) return;
        setPending(p);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  if (!pending) return null;

  const remindLater = () => {
    try {
      const snoozed = (readJson(SNOOZE_KEY) as Record<string, number> | null) ?? {};
      snoozed[pending.orderId] = Date.now() + SNOOZE_MS;
      localStorage.setItem(SNOOZE_KEY, JSON.stringify(snoozed));
    } catch { /* storage blocked: it will simply ask again next time */ }
    setPending(null);
  };
  const cancel = () => {
    try {
      const skipped = (readJson(SKIP_KEY) as string[] | null) ?? [];
      localStorage.setItem(SKIP_KEY, JSON.stringify([...skipped, pending.orderId].slice(-50)));
    } catch { /* ignore */ }
    setPending(null);
  };
  const submit = async () => {
    if (rating < 1) return;
    setSaving(true); setError('');
    try {
      await api.post('/deliveries/reviews', { target: 'MERCHANT', rating, comment: comment.trim() || undefined, merchantId: pending.merchantId, orderId: pending.orderId });
      setPending(null);
    } catch (e: any) {
      if (String(e?.message ?? '').includes('ALREADY_REVIEWED')) setPending(null);
      else setError(t('Could not save your rating. Try again.'));
    } finally { setSaving(false); }
  };

  const LABELS = ['', 'Poor', 'Not great', 'Fine', 'Good', 'Excellent'];

  return (
    <div className="fixed inset-0 z-[80] flex items-end bg-black/50 sm:items-center sm:justify-center" role="dialog" aria-modal="true">
      <div className="w-full rounded-t-3xl bg-white p-5 pb-7 sm:max-w-sm sm:rounded-3xl">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-400">{t('How was your order?')}</p>
        <p className="mt-1 text-lg font-black text-gray-900">{pending.businessName}{pending.branch ? ` · ${pending.branch}` : ''}</p>
        {pending.items.length > 0 && <p className="mt-0.5 truncate text-xs text-gray-500">{pending.items.join(', ')}</p>}
        <div className="my-5 flex justify-center gap-2">
          {[1, 2, 3, 4, 5].map(n => (
            <button key={n} onClick={() => setRating(n)} aria-label={`${n} ${t('stars')}`}>
              <Star size={34} className={n <= rating ? 'fill-amber-400 text-amber-400' : 'text-gray-300'} />
            </button>
          ))}
        </div>
        {rating > 0 && <p className="-mt-3 mb-3 text-center text-xs font-bold text-gray-500">{t(LABELS[rating])}</p>}
        <textarea value={comment} onChange={e => setComment(e.target.value)} rows={2} placeholder={t('Say a little more (optional)')}
          className="w-full resize-none rounded-xl border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-zana-primary" />
        {error && <p className="mt-2 text-xs font-semibold text-red-600">{error}</p>}
        <button onClick={submit} disabled={rating < 1 || saving} className="mt-4 w-full rounded-2xl bg-zana-primary py-3.5 text-sm font-black text-white disabled:opacity-40">
          {saving ? t('Saving…') : t('Submit rating')}
        </button>
        <div className="mt-2 flex gap-2">
          <button onClick={remindLater} className="flex-1 rounded-xl border border-gray-200 py-3 text-sm font-bold text-gray-700">{t('Remind me later')}</button>
          <button onClick={cancel} className="flex-1 rounded-xl py-3 text-sm font-bold text-gray-500">{t('Cancel')}</button>
        </div>
      </div>
    </div>
  );
}
