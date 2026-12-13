'use client';

import { useLang } from '../lib/LangContext';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Clock3, MapPin, Search, Sparkles, Star, Store, X } from 'lucide-react';
import { fetchMarketplaceWithLocation, MarketplaceMerchant } from '../lib/api/marketplace';
import { getLivePosition, LOCATION_ERROR_MESSAGE } from '../lib/location';

type Props = {
  category: 'FOOD' | 'GIFTS' | 'GOODS';
  title: string;
  emptyMessage: string;
};

// Was previously also responsible for showing a selected store's products
// and the entire cart/checkout flow inline on this same screen — tapping
// a store just swapped local state here rather than actually navigating
// anywhere. Now this page has exactly one job: let the customer browse
// stores and pick one. Everything about a specific store — its products,
// search, and the cart itself — now lives on that store's own dedicated
// page, which is where a customer would naturally expect it to be.
export default function ShopPage({ category, title, emptyMessage }: Props) {
  const { t } = useLang();
  const router = useRouter();

  const [merchants, setMerchants] = useState<MarketplaceMerchant[]>([]);
  const [loading, setLoading] = useState(true);
  const [locationFailed, setLocationFailed] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    getLivePosition()
      .then(c => {
        if (!c) { setLocationFailed(true); return [] as MarketplaceMerchant[]; }
        return fetchMarketplaceWithLocation(category, c.lat, c.lng);
      })
      .then(setMerchants)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (m: MarketplaceMerchant) =>
    !q || m.businessName.toLowerCase().includes(q) || (m.branch ?? '').toLowerCase().includes(q) ||
    m.products.some(p => p.name.toLowerCase().includes(q));

  const byOpenThenRating = (a: MarketplaceMerchant, b: MarketplaceMerchant) =>
    Number(b.isOpenNow !== false) - Number(a.isOpenNow !== false) ||
    (b.averageRating ?? 0) - (a.averageRating ?? 0) ||
    (a.distKm ?? 1e9) - (b.distKm ?? 1e9);

  const featured = merchants.filter(m => m.featured).sort((a, b) => (a.featuredRank ?? 99) - (b.featuredRank ?? 99));
  // "Near you" only uses shops whose location Zana has verified and within 10 km, closest first.
  const nearby = merchants
    .filter(m => m.locationVerified && m.distKm != null && m.distKm <= 10)
    .sort((a, b) => (a.distKm ?? 0) - (b.distKm ?? 0))
    .slice(0, 8);
  const everyone = [...merchants].sort(byOpenThenRating);
  const found = everyone.filter(matches);

  const open = (m: MarketplaceMerchant) => router.push(`/shop/store?id=${m.id}&category=${category}`);

  const Card = ({ m, compact = false }: { m: MarketplaceMerchant; compact?: boolean }) => {
    const closed = m.isOpenNow === false;
    return (
      <button
        key={m.id}
        onClick={() => open(m)}
        className={`zana-merchant-card overflow-hidden rounded-[24px] border border-gray-100 bg-white text-left shadow-sm transition-transform active:scale-[0.99] ${compact ? 'w-[260px] shrink-0 snap-start' : 'mb-4 w-full'} ${closed ? 'opacity-80' : ''}`}
      >
        <div className="relative">
          {m.coverUrl ? (
            <img src={m.coverUrl} alt="" className={`w-full object-cover ${compact ? 'h-28' : 'h-36 sm:h-44'} ${closed ? 'grayscale' : ''}`} />
          ) : (
            <div className={`flex w-full items-center justify-center bg-zana-primary-light ${compact ? 'h-24' : 'h-24'}`}>
              <Store size={26} className="text-zana-primary/40" />
            </div>
          )}
          {closed && <span className="absolute left-3 top-3 rounded-full bg-gray-900/80 px-2.5 py-1 text-[10px] font-bold text-white">{t('Closed now')}</span>}
          {!closed && m.featured && <span className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[10px] font-extrabold text-gray-900"><Sparkles size={10} />{t('Featured')}</span>}
        </div>

        <div className="p-4">
          <div className="flex items-start gap-3">
            {m.logoUrl ? (
              <img src={m.logoUrl} alt="" className="-mt-9 h-12 w-12 shrink-0 rounded-xl border-2 border-white object-cover shadow-sm" />
            ) : (
              <div className="-mt-9 flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-white bg-white shadow-sm"><Store size={18} className="text-zana-primary" /></div>
            )}
            <div className="min-w-0 flex-1">
              <p className="line-clamp-1 font-black text-gray-900">{m.businessName}</p>
              {m.branch && <p className="line-clamp-1 text-xs text-gray-400">{m.branch}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-1 text-[11px]">
              {typeof m.averageRating === 'number' && (m.reviewCount ?? 0) > 0 ? (
                <>
                  <Star size={12} className="fill-amber-400 text-amber-400" />
                  <strong className="text-gray-800">{m.averageRating.toFixed(1)}</strong>
                  <span className="text-gray-400">({m.reviewCount})</span>
                </>
              ) : (
                <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-500">{t('New')}</span>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11px]">
            {m.distanceText && (<><span className="flex items-center gap-1 text-gray-500"><MapPin size={10} /> {m.distanceText}</span><span className="text-gray-300">·</span></>)}
            <span className="font-bold text-zana-primary">
              {m.deliveryFeeIsMinimum ? `${t('From')} ` : ''}{m.deliveryFee.toLocaleString()} RWF {t('delivery')}
            </span>
            {!compact && (<><span className="text-gray-300">·</span><span className="text-gray-500">{m.products.length} {t(m.products.length === 1 ? 'item' : 'items')}</span></>)}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-[#F0F8F5] px-3 py-2.5 text-[11px] text-gray-600">
            <span className="flex items-center gap-1.5">
              <Clock3 size={12} className="text-[#00866F]" />
              {t('Prep')} <strong className="text-gray-900">{m.prepMinutes} min</strong>
            </span>
            {!compact && (<><span className="text-gray-300">·</span><span>{t('Delivery')} <strong className="text-gray-900">{m.deliveryMinutes} min</strong></span></>)}
            <span className="ml-auto font-extrabold text-[#007D68]">{t('Total')} {m.etaMinutes ?? (m.prepMinutes + m.deliveryMinutes)} min</span>
          </div>
        </div>
      </button>
    );
  };

  const Row = ({ title, items }: { title: string; items: MarketplaceMerchant[] }) =>
    items.length === 0 ? null : (
      <section className="mb-6">
        <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-gray-900">{title}</h2>
        <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 pt-9 [scrollbar-width:none] sm:-mx-6 sm:px-6" style={{ marginTop: '-1.5rem' }}>
          {items.map(m => <Card key={m.id} m={m} compact />)}
        </div>
      </section>
    );

  return (
    <div className="zana-marketplace-page zana-page-enter min-h-screen bg-gray-50 pb-28">
      <div className="zana-marketplace-header sticky top-0 z-10 border-b border-gray-100 bg-white px-4 pb-3 pt-8">
        <div className="flex items-center gap-3">
          <button onClick={() => router.back()} className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100"><ArrowLeft size={16} /></button>
          <div className="min-w-0"><p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-zana-primary">ZANA MARKETPLACE</p><h1 className="mt-0.5 text-xl font-black tracking-tight text-gray-900">{t(title)}</h1></div>
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2.5 focus-within:border-zana-primary">
          <Search size={16} className="text-gray-400" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Search shops or items')} className="flex-1 bg-transparent text-sm outline-none" aria-label={t('Search shops or items')} />
          {query && <button onClick={() => setQuery('')} aria-label={t('Clear search')}><X size={15} className="text-gray-400" /></button>}
        </div>
      </div>

      <div className="zana-marketplace-list p-4 sm:p-6">
        {locationFailed && (
          <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm font-bold text-red-700">{t(LOCATION_ERROR_MESSAGE)}</p>
        )}
        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label={t('Loading stores')}>
            {[0, 1, 2].map(item => (
              <div key={item} className="overflow-hidden rounded-[24px] border border-gray-100 bg-white p-4">
                <div className="zana-loading-skeleton h-28 w-full rounded-2xl" />
                <div className="mt-4 flex items-center gap-3"><div className="zana-loading-skeleton h-11 w-11 shrink-0 rounded-xl" /><div className="flex-1 space-y-2"><div className="zana-loading-skeleton h-3 w-3/4 rounded-full" /><div className="zana-loading-skeleton h-2.5 w-1/2 rounded-full" /></div></div>
                <div className="zana-loading-skeleton mt-4 h-3 w-full rounded-full" />
              </div>
            ))}
          </div>
        )}

        {!loading && merchants.length === 0 && (
          <div className="py-16 text-center">
            <Store size={40} className="mx-auto mb-3 text-gray-200" />
            <p className="text-sm text-gray-500">{t(emptyMessage)}</p>
            <p className="mt-1 text-xs text-gray-400">{t('Check back soon.')}</p>
          </div>
        )}

        {!loading && merchants.length > 0 && q && (
          <>
            <p className="mb-3 text-xs font-semibold text-gray-500">{found.length} {t(found.length === 1 ? 'result' : 'results')}</p>
            {found.length === 0 && <p className="py-12 text-center text-sm text-gray-400">{t('No shops match your search.')}</p>}
            {found.map(m => <Card key={m.id} m={m} />)}
          </>
        )}

        {!loading && merchants.length > 0 && !q && (
          <>
            <Row title={t('Featured')} items={featured} />
            <Row title={t('Near you')} items={nearby} />
            <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-gray-900">{t('All shops')}</h2>
            {everyone.map(m => <Card key={m.id} m={m} />)}
          </>
        )}
      </div>
    </div>
  );
}
