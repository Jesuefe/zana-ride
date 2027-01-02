'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Clock3, Play, Star, Store } from 'lucide-react';
import { fetchMarketplaceWithLocation, MarketplaceMerchant } from '../lib/api/marketplace';
import { useLang } from '../lib/LangContext';

// Restaurants on the home screen. The strip is sorted nearest first, so a customer can glide
// through from the closest to the farthest. Until they touch it, it jumps to a random restaurant
// every 2 seconds to catch the eye.
// Short clips only play when the phone is not in data-saver mode and motion is allowed; otherwise the cover picture shows.
function canPlayVideo() {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !conn?.saveData;
}

export default function StorefrontSlider({ lat, lng, compact = false }: { lat?: number; lng?: number; compact?: boolean }) {
  const { t } = useLang();
  const router = useRouter();
  const [shops, setShops] = useState<MarketplaceMerchant[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<number | null>(null);
  // Shops load after mount, so this is read on the phone only (no server/browser mismatch).
  const [playVideo] = useState(canPlayVideo);
  const stripRef = useRef<HTMLDivElement>(null);
  const pausedUntil = useRef(0);
  const lastShown = useRef(-1);

  useEffect(() => {
    if (lat == null || lng == null) return;
    let cancelled = false;
    fetchMarketplaceWithLocation('FOOD', lat, lng)
      .then(list => { if (!cancelled) setShops(Array.isArray(list) ? list : []); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [lat, lng]);

  // Open restaurants first, then nearest to farthest.
  const sorted = useMemo(() => [...shops].sort((a, b) =>
    Number(b.isOpenNow !== false) - Number(a.isOpenNow !== false) || (a.distKm ?? 1e9) - (b.distKm ?? 1e9)), [shops]);

  useEffect(() => {
    if (sorted.length < 2) return;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const id = window.setInterval(() => {
      if (Date.now() < pausedUntil.current) return;
      const strip = stripRef.current;
      if (!strip) return;
      let next = Math.floor(Math.random() * sorted.length);
      if (next === lastShown.current) next = (next + 1) % sorted.length;
      lastShown.current = next;
      setActive(next);
      const card = strip.children[next] as HTMLElement | undefined;
      if (card) strip.scrollTo({ left: Math.max(0, card.offsetLeft - 4), behavior: 'smooth' });
    }, 2000);
    return () => window.clearInterval(id);
  }, [sorted.length]);

  const hold = () => { pausedUntil.current = Date.now() + 10000; setActive(null); };

  if (!loading && sorted.length === 0) return null;

  // Compact: a short row of small cards, so the whole home screen fits without scrolling.
  if (compact) {
    return (
      <section aria-label={t('Restaurants near you')} className="zana-front-compact">
        <div className="zana-front-head">
          <h2>{t('Hungry? Pick a storefront')}</h2>
          <button onClick={() => router.push('/food')}>{t('See all')}</button>
        </div>
        <div className="zana-front-strip">
          {loading && [0, 1].map(i => <div key={i} className="zana-front-card is-loading" />)}
          {sorted.map((m, idx) => {
            const closed = m.isOpenNow === false;
            const hasVideo = Boolean(m.videoUrl);
            return (
              <button key={m.id} onClick={() => router.push(`/shop/store?id=${m.id}&category=FOOD`)} className={'zana-front-card' + (closed ? ' is-closed' : '') + (hasVideo ? ' has-video' : '')}
                style={m.coverUrl ? { backgroundImage: `url(${m.coverUrl})` } : undefined}>
                {hasVideo && playVideo && !closed && idx < 3 && (
                  <video className="zana-front-video" src={m.videoUrl!} poster={m.coverUrl ?? undefined} autoPlay muted loop playsInline preload="metadata" aria-hidden="true" />
                )}
                {hasVideo && <span className="zana-front-tag"><Play size={9} fill="currentColor" />{t('VIDEO')}</span>}
                <span className="zana-front-eta">{closed ? t('Closed') : `${m.etaMinutes ?? m.prepMinutes + m.deliveryMinutes} ${t('min')}`}</span>
                <strong>{m.businessName}</strong>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section aria-label={t('Restaurants near you')} className="mb-3">
      <div className="mb-2 flex items-center justify-between px-0.5">
        <div>
          <p className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-gray-400">{t('RESTAURANTS')}</p>
          <h2 className="text-base font-extrabold leading-tight text-gray-900">{t('Hungry? Pick a storefront')}</h2>
        </div>
        <button onClick={() => router.push('/food')} className="flex items-center gap-1 text-[11px] font-bold text-zana-primary">
          {t('See all')} <ArrowRight size={13} />
        </button>
      </div>
      <div
        ref={stripRef}
        onTouchStart={hold} onPointerDown={hold} onWheel={hold}
        className="relative -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {loading && [0].map(i => <div key={i} className="h-[210px] w-full shrink-0 animate-pulse rounded-2xl bg-gray-100" />)}
        {sorted.map((m, i) => {
          const closed = m.isOpenNow === false;
          return (
            <button
              key={m.id}
              onClick={() => router.push(`/shop/store?id=${m.id}&category=FOOD`)}
              className={`w-full shrink-0 snap-center overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition-all active:scale-[0.98] ${active === i ? 'border-zana-primary ring-2 ring-zana-primary/30' : 'border-gray-100'} ${closed ? 'opacity-70' : ''}`}
            >
              <div className="relative h-[150px] bg-gray-100">
                {m.coverUrl
                  ? <img src={m.coverUrl} alt="" className={`h-full w-full object-cover ${closed ? 'grayscale' : ''}`} />
                  : <div className="grid h-full w-full place-items-center text-gray-300"><Store size={26} /></div>}
                {m.distanceText && <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[9px] font-bold text-white">{m.distanceText}</span>}
                {closed && <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[9px] font-bold text-gray-700">{t('Closed')}</span>}
              </div>
              <div className="p-3">
                <p className="truncate text-base font-extrabold text-gray-900">{m.businessName}</p>
                <div className="mt-1 flex items-center gap-2 text-xs font-semibold text-gray-500">
                  {m.averageRating != null && <span className="flex items-center gap-0.5 text-amber-600"><Star size={13} className="fill-current" />{m.averageRating.toFixed(1)}</span>}
                  <span className="flex items-center gap-0.5"><Clock3 size={13} />{m.etaMinutes ?? m.prepMinutes + m.deliveryMinutes} {t('min')}</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
