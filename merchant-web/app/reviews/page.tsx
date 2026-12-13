'use client';

import { useEffect, useState } from 'react';
import { Star, MessageSquare } from 'lucide-react';
import Topbar from '../../components/Topbar';
import { useLang } from '../../lib/LangContext';
import { fetchMyReviews, MyReviews } from '../../lib/api/merchant';

function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} size={size} className={i <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'text-gray-200'} />
      ))}
    </span>
  );
}

export default function ReviewsPage() {
  const { t } = useLang();
  const [data, setData] = useState<MyReviews | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<number | null>(null);

  useEffect(() => {
    fetchMyReviews().then(setData).catch(e => setError(e?.message ?? 'Could not load your reviews.'));
  }, []);

  const shown = (data?.reviews ?? []).filter(r => (filter ? r.rating === filter : true));
  const max = Math.max(1, ...Object.values(data?.distribution ?? { '5': 1 }));

  return (
    <div className="pb-24">
      <Topbar title={t('Ratings & reviews')} />
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

      <div className="mb-4 rounded-2xl bg-white p-5 shadow-sm">
        {!data ? (
          <p className="text-sm text-gray-400">{t('Loading…')}</p>
        ) : data.count === 0 ? (
          <div className="py-4 text-center">
            <Star size={30} className="mx-auto mb-2 text-gray-200" />
            <p className="text-sm font-bold text-gray-900">{t('No ratings yet')}</p>
            <p className="mt-1 text-xs text-gray-500">{t('Customers can rate you after their order is delivered.')}</p>
          </div>
        ) : (
          <div className="flex items-center gap-5">
            <div className="text-center">
              <p className="text-5xl font-black text-gray-900">{data.average?.toFixed(1)}</p>
              <Stars value={data.average ?? 0} size={16} />
              <p className="mt-1 text-[11px] text-gray-500">{data.count} {t(data.count === 1 ? 'review' : 'reviews')}</p>
            </div>
            <div className="flex-1 space-y-1.5">
              {[5, 4, 3, 2, 1].map(n => (
                <button key={n} onClick={() => setFilter(filter === n ? null : n)} className="flex w-full items-center gap-2 text-[11px]">
                  <span className={`w-3 font-bold ${filter === n ? 'text-zana-primary' : 'text-gray-500'}`}>{n}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                    <span className="block h-full rounded-full bg-amber-400" style={{ width: `${((data.distribution[String(n)] ?? 0) / max) * 100}%` }} />
                  </span>
                  <span className="w-6 text-right text-gray-400">{data.distribution[String(n)] ?? 0}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {filter && (
        <button onClick={() => setFilter(null)} className="mb-3 rounded-full bg-zana-primary-light px-3 py-1 text-xs font-bold text-zana-primary">
          {filter} ★ · {t('Show all')}
        </button>
      )}

      <div className="space-y-2">
        {shown.map(r => (
          <div key={r.id} className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-gray-900">{r.customerName}</p>
              <p className="text-[11px] text-gray-400">{new Date(r.createdAt).toLocaleDateString()}</p>
            </div>
            <div className="mt-1"><Stars value={r.rating} /></div>
            {r.comment ? <p className="mt-2 text-sm text-gray-700">{r.comment}</p> : <p className="mt-2 flex items-center gap-1 text-xs text-gray-400"><MessageSquare size={12} />{t('No written comment')}</p>}
          </div>
        ))}
        {data && data.count > 0 && shown.length === 0 && <p className="py-6 text-center text-sm text-gray-400">{t('No reviews with this rating.')}</p>}
      </div>
    </div>
  );
}
