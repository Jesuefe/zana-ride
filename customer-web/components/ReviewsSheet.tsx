'use client';

import { useEffect, useState } from 'react';
import { Star, X } from 'lucide-react';
import { fetchReviews, PublicReview } from '../lib/api/deliveries';
import { useLang } from '../lib/LangContext';

// Bottom sheet listing what customers said about a kitchen or store.
export default function ReviewsSheet({ target, id, name, onClose }: { target: 'MERCHANT' | 'MARKET'; id: string; name: string; onClose: () => void }) {
  const { t } = useLang();
  const [rows, setRows] = useState<PublicReview[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let off = false;
    fetchReviews(target, id).then(r => { if (!off) setRows(Array.isArray(r) ? r : []); }).catch(() => { if (!off) setFailed(true); });
    return () => { off = true; };
  }, [target, id]);

  return (
    <div className="fixed inset-0 z-[80] flex items-end bg-black/40" onClick={onClose}>
      <div role="dialog" aria-label={t('Reviews')} onClick={e => e.stopPropagation()} className="max-h-[80vh] w-full overflow-y-auto rounded-t-3xl bg-white p-4 pb-8">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-gray-900">{name} · {t('Reviews')}</h3>
          <button onClick={onClose} aria-label={t('Close')} className="grid h-8 w-8 place-items-center rounded-full bg-gray-100"><X size={16} /></button>
        </div>
        {failed && <p className="text-sm text-red-600">{t('Could not load reviews. Please try again.')}</p>}
        {!failed && rows === null && <p className="text-sm text-gray-400">{t('Loading…')}</p>}
        {rows?.length === 0 && <p className="py-6 text-center text-sm text-gray-400">{t('No reviews yet. Be the first after your order.')}</p>}
        <ul className="space-y-3">
          {rows?.map(r => (
            <li key={r.id} className="rounded-2xl border border-gray-100 p-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-gray-900">{r.name}</p>
                <span className="text-[11px] text-gray-400">{new Date(r.createdAt).toLocaleDateString()}</span>
              </div>
              <div className="mt-1 flex">{[1, 2, 3, 4, 5].map(n => <Star key={n} size={13} className={n <= r.rating ? 'fill-amber-400 text-amber-400' : 'text-gray-200'} />)}</div>
              {r.comment && <p className="mt-1.5 text-sm text-gray-600">{r.comment}</p>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
