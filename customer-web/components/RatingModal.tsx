'use client';

import { useState } from 'react';
import { Star, X, Loader2 } from 'lucide-react';
import { api } from '../lib/api/client';
import { useLang } from '../lib/LangContext';
import { maybeAskForStoreReview } from '../lib/storeReview';
import TipPanel from './TipPanel';
import { fetchTipJob, type TipJobStatus } from '../lib/api/tips';

export default function RatingModal({
  tripId,
  driverName,
  onClose,
}: {
  tripId: string;
  driverName: string;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [score, setScore] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [tip, setTip] = useState<TipJobStatus | null>(null);

  const QUICK = ['Great driver!', 'Very punctual', 'Safe driving', 'Friendly', 'Clean vehicle'];

  const handleSubmit = async () => {
    if (score === 0) return;
    setSubmitting(true);
    try {
      await api.post(`/ratings/trip/${tripId}`, { score, comment, raterRole: 'CUSTOMER' });
      setDone(true);
      // Offer an optional tip when it is switched on and this ride can still be tipped.
      const offer = await fetchTipJob({ tripId }).catch(() => null);
      if (offer?.enabled && offer.eligible) { setTip(offer); return; }
      // A happy rider may get Google's rating sheet after our thank-you; failures never matter here.
      setTimeout(() => { onClose(); void maybeAskForStoreReview(score).catch(() => {}); }, 1500);
    } catch {
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50">
      <div className="w-full bg-white rounded-t-2xl p-6 animate-fade-slide-up">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-bold text-gray-900">{t("Rate your ride")}</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center">
            <X size={15} />
          </button>
        </div>

        {done ? (
          <div className="text-center py-4">
            <p className="text-2xl mb-2 font-bold text-zana-primary">{t('Thank you!')}</p>
            <p className="font-semibold text-gray-900">{t('Thanks for rating')} {driverName}!</p>
            {tip && (
              <div className="mt-4 border-t border-gray-100 pt-4 text-left">
                <TipPanel job={{ tripId }} status={tip} driverName={driverName}
                  onFinished={() => { onClose(); void maybeAskForStoreReview(score).catch(() => {}); }} />
              </div>
            )}
          </div>
        ) : (
          <>
            <p className="text-sm text-gray-500 mb-4 text-center">{t('How was your ride with')} <strong>{driverName}</strong>?</p>

            {/* Stars */}
            <div className="flex justify-center gap-3 mb-5">
              {[1, 2, 3, 4, 5].map(s => (
                <button key={s} onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(0)} onClick={() => setScore(s)}>
                  <Star
                    size={36}
                    className={`transition-colors ${s <= (hover || score) ? 'text-zana-secondary fill-zana-secondary' : 'text-gray-200'}`}
                  />
                </button>
              ))}
            </div>

            {score > 0 && (
              <>
                {/* Quick tags */}
                <div className="flex flex-wrap gap-2 mb-4">
                  {QUICK.map(tag => (
                    <button
                      key={t(tag)}
                      onClick={() => setComment(c => c.includes(tag) ? c.replace(tag, '').trim() : `${c} ${t(tag)}`.trim())}
                      className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                        comment.includes(tag) ? 'bg-zana-primary text-white border-zana-primary' : 'border-gray-200 text-gray-600'
                      }`}
                    >
                      {t(tag)}
                    </button>
                  ))}
                </div>

                <textarea
                  value={comment}
                  onChange={e => setComment(e.target.value)}
                  placeholder={t('Add a comment (optional)')}
                  rows={2}
                  className="w-full text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none resize-none mb-4"
                />
              </>
            )}

            <button
              onClick={handleSubmit}
              disabled={score === 0 || submitting}
              className="w-full bg-zana-primary text-white font-semibold py-3 rounded-xl flex items-center justify-center gap-2 disabled:opacity-40"
            >
              {submitting ? <Loader2 size={16} className="animate-spin" /> : null}
              {submitting ? t('Submitting…') : t('Submit Rating')}
            </button>

            <button onClick={onClose} className="w-full text-center text-sm text-gray-400 mt-3">
              Skip
            </button>
          </>
        )}
      </div>
    </div>
  );
}
