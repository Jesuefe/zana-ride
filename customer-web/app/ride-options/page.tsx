'use client';

import { Suspense, useEffect, useState } from 'react';
import { useLang } from '../../lib/LangContext';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronRight, Clock, MapPin, Check, Motorbike, CarFront, Pencil, Search, Loader2, X, Zap } from 'lucide-react';
import { estimateRide, createRide, ServiceType, fetchWallet, validateRidePromo, type SurgeInfo, type RideEstimateResponse } from '../../lib/api/trips';
import { ApiError, api } from '../../lib/api/client';
import BrandedMap from '../../components/BrandedMap';
import { LOCATION_ERROR_MESSAGE } from '../../lib/location';
import { useNearbyRiders } from '../../lib/zanaRiders';
import { useLivePickup, rememberManualPickup } from '../../lib/useLivePickup';
import { reverseGeocode } from '../../lib/geocode';
import { searchPlaces, getPlaceCoordinates, type PlaceSuggestion } from '../../lib/places-api';
import ZanaLoading from '../../components/ZanaLoading';
import { useServiceCharge } from '../../lib/serviceCharge';

type Option = { service: ServiceType; label: string; sub: string; icon: 'bike' | 'car' };

const OPTIONS: Option[] = [
  { service: 'BIKE', label: 'Moto', sub: 'Fast and affordable · 1 passenger', icon: 'bike' },
  { service: 'ECONOMY', label: 'Basic Car', sub: 'Comfortable · up to 4', icon: 'car' },
  { service: 'COMFORT', label: 'Premium Car', sub: 'More comfort · up to 4', icon: 'car' },
];

const PAYMENT_OPTIONS = [
  {
    id: 'CASH' as const,
    label: 'Cash',
    sub: 'Pay the driver directly',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="2" y="6" width="20" height="12" rx="2"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>
    ),
  },
  {
    id: 'WALLET' as const,
    label: 'Zana Wallet',
    sub: 'Deducted at trip end',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M20 7H4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"/>
        <circle cx="17" cy="12" r="1.5" fill="currentColor"/>
      </svg>
    ),
  },
  {
    id: 'MOBILE_MONEY' as const,
    label: 'Mobile Money',
    sub: 'MoMo request at trip end',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="5" y="2" width="14" height="20" rx="2"/>
        <path d="M9 18h6" strokeLinecap="round"/>
        <circle cx="12" cy="7" r="1" fill="currentColor"/>
      </svg>
    ),
  },
];

function RideOptionsContent({ initialPickup, initialAddress }: { initialPickup: { lat: number; lng: number }; initialAddress: string }) {
  const { t } = useLang();
  const router = useRouter();
  const params = useSearchParams();

  const destName = params.get('name') ?? '';
  const destAddress = params.get('address') ?? '';
  const destLat = Number(params.get('lat'));
  const destLng = Number(params.get('lng'));
  const preselected = params.get('service') as ServiceType | null;
  const [pickup, setPickup] = useState(initialPickup);
  const nearbyRiders = useNearbyRiders(pickup);
  const [pickupAddress, setPickupAddress] = useState(initialAddress);
  const [editingPickup, setEditingPickup] = useState(false);
  const [pickupQuery, setPickupQuery] = useState('');
  const [pickupResults, setPickupResults] = useState<PlaceSuggestion[]>([]);
  const [pickupSearching, setPickupSearching] = useState(false);

  // Inline pickup search on the booking screen (in addition to dragging the pin).
  useEffect(() => {
    if (!editingPickup) return;
    const q = pickupQuery.trim();
    if (q.length < 2) { setPickupResults([]); setPickupSearching(false); return; }
    setPickupSearching(true);
    let live = true;
    const id = setTimeout(() => {
      searchPlaces(q, pickup)
        .then(rows => { if (live) setPickupResults(rows); })
        .catch(() => { if (live) setPickupResults([]); })
        .finally(() => { if (live) setPickupSearching(false); });
    }, 300);
    return () => { live = false; clearTimeout(id); };
  }, [pickupQuery, editingPickup, pickup]);

  const [fares, setFares] = useState<Record<ServiceType, number>>({ BIKE: 0, ECONOMY: 0, COMFORT: 0 });
  const [fareError, setFareError] = useState<string | null>(null);
  const [surges, setSurges] = useState<Record<ServiceType, SurgeInfo | null>>({ BIKE: null, ECONOMY: null, COMFORT: null });
  const [fareRefresh, setFareRefresh] = useState(0);
  const [loadingFares, setLoadingFares] = useState(true);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [selected, setSelected] = useState<ServiceType | null>(preselected && ['BIKE', 'ECONOMY', 'COMFORT'].includes(preselected) ? preselected : null);
  const [step, setStep] = useState<'select' | 'confirm'>('select');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'WALLET' | 'MOBILE_MONEY' | 'BUSINESS'>('WALLET');
  const sc = useServiceCharge();
  const [businesses, setBusinesses] = useState<{ businessId: string; name: string; remainingThisMonth: number | null }[]>([]);
  const [businessId, setBusinessId] = useState<string | null>(null);
  useEffect(() => {
    api.get<{ businessId: string; name: string; remainingThisMonth: number | null }[]>('/business/me')
      .then(r => setBusinesses(Array.isArray(r) ? r : [])).catch(() => {});
  }, []);
  const [promoCode, setPromoCode] = useState('');
  const [promoDiscount, setPromoDiscount] = useState(0);
  const [promoMessage, setPromoMessage] = useState('');
  const [validatingPromo, setValidatingPromo] = useState(false);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [routeInfo, setRouteInfo] = useState<{ distanceText: string; durationText: string } | null>(null);

  useEffect(() => {
    setLoadingFares(true);
    (async () => {
      try {
        const estimates = await Promise.allSettled([
          estimateRide(pickup, { lat: destLat, lng: destLng }, 'BIKE'),
          estimateRide(pickup, { lat: destLat, lng: destLng }, 'ECONOMY'),
          estimateRide(pickup, { lat: destLat, lng: destLng }, 'COMFORT'),
        ]);
        const [bike, economy, comfort] = estimates;
        const nextFares = {
          BIKE: bike.status === 'fulfilled' ? bike.value.fare : 0,
          ECONOMY: economy.status === 'fulfilled' ? economy.value.fare : 0,
          COMFORT: comfort.status === 'fulfilled' ? comfort.value.fare : 0,
        };
        setFares(nextFares);
        const surgeOf = (r: PromiseSettledResult<RideEstimateResponse>) =>
          r.status === 'fulfilled' && r.value.surge && r.value.surge.multiplier > 1 ? r.value.surge : null;
        setSurges({ BIKE: surgeOf(bike), ECONOMY: surgeOf(economy), COMFORT: surgeOf(comfort) });
        if (bike.status === 'fulfilled') {
          setRouteInfo({
            distanceText: `${bike.value.distanceKm.toFixed(1)} km`,
            durationText: `~${Math.max(1, Math.round(bike.value.durationMinutes))} min`,
          });
        }
        setFareError(Object.values(nextFares).some(fare => fare > 0) ? null : t('Could not calculate the ride fare. Please try again.'));
      } catch {
        setFares({ BIKE: 0, ECONOMY: 0, COMFORT: 0 });
        setFareError(t('Could not calculate the ride fare. Please try again.'));
      } finally {
        setLoadingFares(false);
      }
    })();
    // Also fetch wallet balance to warn if insufficient
    fetchWallet().then((w: any) => setWalletBalance(w.balance)).catch(() => {});
  }, [pickup.lat, pickup.lng, destLat, destLng, t, fareRefresh]);

  const handlePickupChange = (coords: { lat: number; lng: number }, knownAddress?: string) => {
    setPromoDiscount(0); setPromoMessage('');
    setPickup({ lat: coords.lat, lng: coords.lng });
    rememberManualPickup(coords, knownAddress ?? null);
    if (knownAddress) setPickupAddress(knownAddress);
    else {
      setPickupAddress(t('Locating…'));
      reverseGeocode(coords.lat, coords.lng).then(a => { setPickupAddress(a ?? t('Current location')); if (a) rememberManualPickup(coords, a); });
    }
    setStep('select');
  };

  const closePickupEdit = () => { setEditingPickup(false); setPickupQuery(''); setPickupResults([]); };
  const choosePickup = async (s: PlaceSuggestion) => {
    const p = await getPlaceCoordinates(s.placeId);
    if (!p) return;
    handlePickupChange({ lat: p.lat, lng: p.lng }, p.address);
    closePickupEdit();
  };

  const handleSelect = (service: ServiceType) => {
    setPromoDiscount(0); setPromoMessage('');
    setSelected(service);
    setStep('confirm');
  };

  const selectedFare = selected ? Math.max(0, fares[selected] - promoDiscount) : 0;
  const applyPromo = async () => {
    if (!selected || !promoCode.trim()) { setPromoMessage(t('Enter a promo code first.')); return; }
    setValidatingPromo(true); setPromoMessage(''); setPromoDiscount(0);
    try {
      const result = await validateRidePromo(promoCode.trim(), selected, fares[selected]);
      setPromoDiscount(result.discountAmount);
      setPromoMessage(t('Promo applied. You save {{amount}} RWF.').replace('{{amount}}', result.discountAmount.toLocaleString()));
    } catch (e: any) { setPromoMessage(e?.message || t('This promo code is not valid for this ride.')); }
    finally { setValidatingPromo(false); }
  };
  const walletInsufficient = paymentMethod === 'WALLET' && walletBalance !== null && walletBalance < selectedFare;

  const handleBook = async () => {
    if (!selected) return;
    setBooking(true);
    setError(null);
    try {
      const trip = await createRide({
        serviceType: selected,
        pickupAddress,
        pickupLat: pickup.lat,
        pickupLng: pickup.lng,
        destinationAddress: destAddress,
        destinationLat: destLat,
        destinationLng: destLng,
        paymentMethod,
        ...(paymentMethod === 'BUSINESS' && businessId ? { businessId } : {}),
        expectedFare: fares[selected],
        promoCode: promoDiscount > 0 ? promoCode.trim() : undefined,
      });
      router.push(`/tracking?tripId=${trip.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.message === 'FARE_CHANGED') {
        // Surge or rate card moved since the quote. Re-price and let the
        // passenger confirm the new amount rather than failing silently.
        setPromoDiscount(0); setPromoMessage('');
        setFareRefresh(n => n + 1);
        setError(t('Prices just changed because demand moved. Check the new fare and confirm again.'));
      } else if (err instanceof ApiError && err.message.startsWith('BUSINESS_')) {
        setError(
          err.message === 'BUSINESS_PERSONAL_LIMIT_REACHED' ? t('This ride is over your monthly company limit. Choose another way to pay.')
          : err.message === 'BUSINESS_MONTHLY_LIMIT_REACHED' ? t("Your company's monthly ride budget is used up. Choose another way to pay.")
          : t('This company account cannot be used right now. Choose another way to pay.'),
        );
      } else {
        setError(err instanceof ApiError ? err.message : t('Could not reach the server.'));
      }
      setBooking(false);
    }
  };

  const selectedOption = OPTIONS.find(o => o.service === selected);

  // ─── STEP 1: Select ride type ───────────────────────────────────────
  if (step === 'select') {
    return (
      <div className="zana-page-enter zana-ride-options flex h-[100dvh] flex-col overflow-hidden bg-gray-50">
        {/* Map */}
        <div className="relative flex-shrink-0" style={{ height: 'clamp(220px, 38dvh, 420px)' }}>
          <BrandedMap
            origin={pickup}
            destination={{ lat: destLat, lng: destLng }}
            vehicleType={selected ?? 'BIKE'}
            nearbyDrivers={nearbyRiders}
            height="100%"
            draggablePickup
            onPickupChange={c => handlePickupChange(c)}
            onRouteInfo={setRouteInfo}
          />
          <div className="pointer-events-none absolute bottom-8 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/70 px-3 py-1.5 text-[11px] font-semibold text-white shadow">
            {t('Drag the green pin to adjust pickup')}
          </div>
          <button
            onClick={() => router.back()}
            className="zana-glass-control absolute top-10 left-4 z-10 w-10 h-10 rounded-full bg-white shadow flex items-center justify-center"
          >
            <ArrowLeft size={18} className="text-gray-700" />
          </button>
        </div>

        {/* Bottom sheet */}
        <div className="zana-glass-sheet min-h-0 flex-1 overscroll-contain bg-white rounded-t-3xl -mt-5 overflow-y-auto pb-[calc(var(--zana-bottom-nav-reserve,4.85rem)+env(safe-area-inset-bottom,0px))] shadow-2xl [-webkit-overflow-scrolling:touch] [touch-action:pan-y]">
          <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mt-3" />

          {/* Route summary */}
          <div className="px-4 pt-3 pb-4 border-b border-gray-100">
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center gap-1 mt-1 shrink-0">
                <div className="w-2.5 h-2.5 rounded-full bg-zana-primary" />
                <div className="w-0.5 h-6 bg-gray-200" />
                <div className="w-2.5 h-2.5 rounded-full bg-amber-500" />
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <button
                  type="button"
                  onClick={() => (editingPickup ? closePickupEdit() : setEditingPickup(true))}
                  aria-expanded={editingPickup}
                  aria-label={t('Change pickup')}
                  className="flex w-full items-center gap-2 text-left"
                >
                  <span className="flex-1 min-w-0 text-sm text-gray-700 truncate">{pickupAddress}</span>
                  <span className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-zana-primary">
                    {editingPickup ? <X size={13} /> : <Pencil size={12} />}{editingPickup ? t('Cancel') : t('Edit')}
                  </span>
                </button>
                {editingPickup && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                      <input
                        autoFocus
                        value={pickupQuery}
                        onChange={e => setPickupQuery(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && pickupResults[0]) choosePickup(pickupResults[0]); if (e.key === 'Escape') closePickupEdit(); }}
                        placeholder={t('Search pickup location')}
                        autoComplete="off"
                        enterKeyHint="search"
                        className="flex-1 min-w-0 bg-transparent text-base outline-none"
                      />
                      {pickupSearching ? <Loader2 size={16} className="animate-spin text-zana-primary" /> : <Search size={16} className="text-zana-primary" />}
                    </div>
                    {pickupResults.length > 0 && (
                      <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-100 bg-white">
                        {pickupResults.slice(0, 6).map(r => (
                          <button key={r.placeId} type="button" onClick={() => choosePickup(r)} className="flex w-full items-start gap-2 border-b border-gray-50 px-3 py-2.5 text-left last:border-0">
                            <MapPin size={15} className="mt-0.5 shrink-0 text-zana-primary" />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-gray-900">{r.primaryText}</span>
                              <span className="block truncate text-xs text-gray-500">{r.secondaryText || t('Kigali, Rwanda')}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {!pickupSearching && pickupQuery.trim().length >= 2 && pickupResults.length === 0 && (
                      <p className="text-xs text-gray-500">{t('No matching places. Try another spelling or set the pickup on the map.')}</p>
                    )}
                    <p className="text-[11px] text-gray-400">{t('Drag the green pin to adjust pickup')}</p>
                  </div>
                )}
                <p className="text-sm font-semibold text-gray-900 truncate">{destAddress || destName}</p>
              </div>
              {routeInfo && (
                <div className="text-right shrink-0">
                  <p className="text-xs font-semibold text-zana-primary">{routeInfo.durationText}</p>
                  <p className="text-xs text-gray-400">{routeInfo.distanceText}</p>
                </div>
              )}
            </div>
          </div>

          {/* Ride options */}
          <div className="px-4 pt-4 pb-6">
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">{t('Choose a ride')}</p>
            {fareError && <p className="mb-3 text-xs text-red-600">{fareError}</p>}
            {!loadingFares && Object.values(surges).some(Boolean) && (
              <div className="mb-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <Zap size={14} className="mt-0.5 shrink-0" aria-hidden />
                <span><strong>{t(Object.values(surges).find(Boolean)!.label ?? 'Busy period')}:</strong> {t('fares are higher than usual right now. The price you see is the price you pay.')}{' '}{(() => {
                  const m = Object.values(surges).find(Boolean)!.endsInMinutes;
                  if (!m) return t('It can ease as soon as demand drops, so you can also wait a few minutes and check again.');
                  const until = new Date(Date.now() + m * 60_000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
                  return `${t('Expected to last about')} ${m} ${t('min')} (${t('until')} ${until}).`;
                })()}</span>
              </div>
            )}
            <div className="space-y-3">
              {OPTIONS.map(opt => (
                <button
                  key={opt.service}
                  onClick={() => handleSelect(opt.service)}
                  disabled={loadingFares || !!fareError || fares[opt.service] <= 0}
                  className="w-full flex items-center gap-4 bg-white disabled:opacity-50 disabled:pointer-events-none border-2 border-gray-100 hover:border-zana-primary rounded-2xl px-4 py-4 text-left transition-all active:scale-[0.98]"
                >
                  {/* Icon */}
                  <div className="w-14 h-14 rounded-2xl bg-gray-50 flex items-center justify-center shrink-0 text-3xl">
                    {opt.icon === 'bike' ? <Motorbike size={27} strokeWidth={1.8} /> : <CarFront size={29} strokeWidth={1.8} />}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-gray-900">{t(opt.label)}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{t(opt.sub)}</p>
                    {routeInfo && (
                      <div className="flex items-center gap-1 mt-1">
                        <Clock size={10} className="text-gray-400" />
                        <p className="text-[10px] text-gray-400">{routeInfo.durationText}</p>
                      </div>
                    )}
                  </div>

                  {/* Fare */}
                  <div className="text-right shrink-0">
                    {loadingFares ? (
                      <div className="w-16 h-5 bg-gray-100 rounded animate-pulse" />
                    ) : (
                      <>
                        <p className="text-lg font-black text-gray-900">
                          {fares[opt.service].toLocaleString()}
                        </p>
                        <p className="text-xs text-gray-400">RWF</p>
                        {surges[opt.service] && (
                          <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            <Zap size={10} aria-hidden />×{surges[opt.service]!.multiplier} {t(surges[opt.service]!.label ?? 'Busy period')}
                          </p>
                        )}
                      </>
                    )}
                  </div>

                  <ChevronRight size={16} className="text-gray-300 shrink-0" />
                </button>
              ))}
            </div>

            {/* {t('Payment method')} — shown on step 1 so customer sees it before confirming */}
            <div className="mt-5">
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">{t('Payment method')}</p>
              <div className="grid grid-cols-3 gap-2">
                {PAYMENT_OPTIONS.map(({ id, label, icon }) => (
                  <button
                    key={id}
                    onClick={() => setPaymentMethod(id)}
                    className={`flex flex-col items-center gap-1.5 py-3 px-2 rounded-2xl border-2 transition-all ${
                      paymentMethod === id
                        ? 'border-zana-primary bg-zana-primary-light'
                        : 'border-gray-100 bg-white'
                    }`}
                  >
                    <div className={paymentMethod === id ? 'text-zana-primary' : 'text-gray-400'}>
                      {icon}
                    </div>
                    <p className={`text-[11px] font-bold ${paymentMethod === id ? 'text-zana-primary' : 'text-gray-600'}`}>
                      {t(label)}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─── STEP 2: Confirm fare + payment ────────────────────────────────
  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-gray-50">
      {/* Map */}
      <div className="relative flex-shrink-0" style={{ height: 'clamp(220px, 38dvh, 420px)' }}>
        <BrandedMap
          origin={pickup}
          destination={{ lat: destLat, lng: destLng }}
          vehicleType={selected ?? 'BIKE'}
          height="100%"
          onRouteInfo={setRouteInfo}
        />
        <button
          onClick={() => setStep('select')}
          className="absolute top-10 left-4 z-10 w-10 h-10 rounded-full bg-white shadow flex items-center justify-center"
        >
          <ArrowLeft size={18} className="text-gray-700" />
        </button>
      </div>

      {/* Bottom sheet */}
      <div className="min-h-0 flex-1 overscroll-contain bg-white rounded-t-3xl -mt-5 overflow-y-auto pb-[calc(var(--zana-bottom-nav-reserve,4.85rem)+env(safe-area-inset-bottom,0px))] shadow-2xl [-webkit-overflow-scrolling:touch] [touch-action:pan-y]">
        <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mt-3" />

        <div className="px-4 pt-4 pb-6 space-y-4">
          {/* Selected ride + fare */}
          <div className="bg-zana-primary-light rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-xl bg-white text-zana-primary">{selectedOption?.icon === 'bike' ? <Motorbike size={27} strokeWidth={1.8} /> : <CarFront size={29} strokeWidth={1.8} />}</span>
                <div>
                  <p className="font-bold text-gray-900">{selectedOption?.label}</p>
                  <p className="text-xs text-gray-500">{selectedOption?.sub}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-2xl font-black text-zana-primary">
                  {selected ? fares[selected].toLocaleString() : '—'}
                </p>
                <p className="text-xs text-gray-400">RWF</p>
              </div>
            </div>

            {/* Route */}
            <div className="mt-3 pt-3 border-t border-zana-primary/10 flex items-start gap-3">
              <div className="flex flex-col items-center gap-1 mt-1 shrink-0">
                <div className="w-2 h-2 rounded-full bg-zana-primary" />
                <div className="w-0.5 h-5 bg-gray-300" />
                <div className="w-2 h-2 rounded-full bg-amber-500" />
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <p className="text-xs text-gray-600 truncate">{pickupAddress}</p>
                <p className="text-xs font-semibold text-gray-800 truncate">{destAddress || destName}</p>
              </div>
              {routeInfo && (
                <div className="text-right shrink-0">
                  <p className="text-xs font-bold text-zana-primary">{routeInfo.durationText}</p>
                  <p className="text-[10px] text-gray-400">{routeInfo.distanceText}</p>
                </div>
              )}
            </div>
          </div>

          {/* {t('Payment method')} */}
          <div>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">{t('How will you pay?')}</p>
            <div className="space-y-2">
              {PAYMENT_OPTIONS.map(({ id, label, sub, icon }) => {
                const isWallet = id === 'WALLET';
                const insufficient = isWallet && walletBalance !== null && walletBalance < selectedFare;
                return (
                  <button
                    key={id}
                    onClick={() => { setPaymentMethod(id); setBusinessId(null); }}
                    className={`w-full flex items-center gap-3 rounded-2xl px-4 py-3.5 border-2 transition-all ${
                      paymentMethod === id
                        ? insufficient ? 'border-red-400 bg-red-50' : 'border-zana-primary bg-zana-primary-light'
                        : 'border-gray-100 bg-white'
                    }`}
                  >
                    <div className={`shrink-0 ${paymentMethod === id ? insufficient ? 'text-red-500' : 'text-zana-primary' : 'text-gray-400'}`}>
                      {icon}
                    </div>
                    <div className="flex-1 text-left">
                      <p className={`text-sm font-semibold ${paymentMethod === id ? insufficient ? 'text-red-600' : 'text-zana-primary' : 'text-gray-800'}`}>
                        {t(label)}
                      </p>
                      {isWallet && walletBalance !== null ? (
                        <>
                          <p className={`text-xs ${insufficient ? 'text-red-500 font-semibold' : 'text-gray-400'}`}>
                            {insufficient
                              ? `${t('Balance:')} ${walletBalance.toLocaleString()} RWF — ${t('need')} ${(selectedFare - walletBalance).toLocaleString()} ${t('more')}`
                              : `${t('Balance:')} ${walletBalance.toLocaleString()} RWF`}
                          </p>
                          {paymentMethod === 'WALLET' && sc.enabled && sc.chargeFor(selectedFare) > 0 && (
                            <p className="text-[11px] font-semibold text-gray-500">{t('Processing fee')} ({sc.percent}%): {sc.chargeFor(selectedFare).toLocaleString()} RWF · {t('Total from wallet')}: {(selectedFare + sc.chargeFor(selectedFare)).toLocaleString()} RWF</p>
                          )}
                        </>
                      ) : (
                        <p className="text-xs text-gray-400">{t(sub)}</p>
                      )}
                    </div>
                    {paymentMethod === id && !insufficient && (
                      <div className="w-6 h-6 rounded-full bg-zana-primary flex items-center justify-center shrink-0">
                        <Check size={13} className="text-white" />
                      </div>
                    )}
                    {insufficient && paymentMethod === id && (
                      <div className="w-6 h-6 rounded-full bg-red-500 flex items-center justify-center shrink-0 text-white text-xs font-bold">!</div>
                    )}
                  </button>
                );
              })}
            </div>
            {businesses.map(b => {
              const on = paymentMethod === 'BUSINESS' && businessId === b.businessId;
              const over = b.remainingThisMonth !== null && b.remainingThisMonth < selectedFare;
              return (
                <button
                  key={b.businessId}
                  disabled={over}
                  onClick={() => { setPaymentMethod('BUSINESS'); setBusinessId(b.businessId); }}
                  className={`mt-2 w-full flex items-center gap-3 rounded-2xl px-4 py-3.5 border-2 transition-all disabled:opacity-50 ${on ? 'border-zana-primary bg-zana-primary-light' : 'border-gray-100 bg-white'}`}
                >
                  <div className={`shrink-0 ${on ? 'text-zana-primary' : 'text-gray-400'}`}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4"/></svg>
                  </div>
                  <div className="flex-1 text-left">
                    <p className={`text-sm font-semibold ${on ? 'text-zana-primary' : 'text-gray-800'}`}>{b.name}</p>
                    <p className="text-xs text-gray-400">
                      {over ? t('Over your company limit for this month')
                        : b.remainingThisMonth !== null ? `${t('Company account')} · ${b.remainingThisMonth.toLocaleString()} RWF ${t('left this month')}`
                        : t('Company account · billed to your employer')}
                    </p>
                  </div>
                  {on && (
                    <div className="w-6 h-6 rounded-full bg-zana-primary flex items-center justify-center shrink-0">
                      <Check size={13} className="text-white" />
                    </div>
                  )}
                </button>
              );
            })}
            {/* Nudge toward wallet when they've picked something else */}
            {paymentMethod !== 'WALLET' && paymentMethod !== 'BUSINESS' && !walletInsufficient && (
              <div className="mt-3 flex items-center gap-2 bg-zana-primary-light rounded-xl px-3 py-2.5">
                <span className="text-sm shrink-0"><Check size={15} className="text-zana-primary" /></span>
                <p className="text-[11px] text-gray-700 leading-snug">
                  {t('Paying from your Zana Wallet costs less in fees and skips the payment prompt.')}
                </p>
              </div>
            )}

            {/* Insufficient funds banner */}
            {walletInsufficient && (
              <div className="mt-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-start gap-2">
                <span className="text-amber-500 text-base shrink-0"><MapPin size={16} /></span>
                <div>
                  <p className="text-xs font-bold text-amber-800">{t('Insufficient wallet balance')}</p>
                  <p className="text-xs text-amber-600 mt-0.5">
                    Your wallet has {walletBalance?.toLocaleString()} RWF but this ride costs {selectedFare.toLocaleString()} RWF.
                    Please choose Mobile Money or Cash, or top up your wallet first.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-gray-200 bg-white px-3 py-3">
            <label htmlFor="ride-promo-code" className="mb-1.5 block text-xs font-bold text-gray-600">{t('Promo code')}</label>
            <div className="flex gap-2"><input id="ride-promo-code" value={promoCode} onChange={e => { setPromoCode(e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 32)); setPromoDiscount(0); setPromoMessage(''); }} placeholder={t('Enter promo code (optional)')} autoCapitalize="characters" className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm font-semibold uppercase tracking-wide text-gray-900 outline-none focus:border-zana-primary" /><button type="button" onClick={applyPromo} disabled={validatingPromo || !selected || !promoCode.trim()} className="rounded-lg bg-zana-primary px-4 py-2 text-xs font-black text-white disabled:opacity-50">{validatingPromo ? '...' : t('Apply')}</button></div>
            {promoMessage && <p className={`mt-2 text-xs font-semibold ${promoDiscount > 0 ? 'text-emerald-700' : 'text-red-600'}`}>{promoMessage}</p>}
            {promoDiscount > 0 && <div className="mt-2 flex justify-between text-xs"><span className="text-gray-500">{t('Discount')}</span><strong className="text-emerald-700">−{promoDiscount.toLocaleString()} RWF</strong></div>}
          </div>

          {/* Fare breakdown note */}
          <div className="bg-gray-50 rounded-xl px-4 py-3 flex items-start gap-2">
            <MapPin size={14} className="text-gray-400 mt-0.5 shrink-0" />
            <p className="text-xs text-gray-500 leading-relaxed">
              {t('Fare is calculated by distance and vehicle type.')}
            </p>
          </div>

          {error && <p className="text-xs text-red-600 text-center">{error}</p>}

          {/* Book button */}
          <button
            onClick={handleBook}
            disabled={booking || loadingFares || walletInsufficient}
            className="w-full bg-zana-primary text-white font-black text-base py-4 rounded-2xl disabled:opacity-40 transition-transform active:scale-[0.98] flex items-center justify-center gap-2"
          >
            {booking ? (
              <>
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                {t('Finding your driver...')}
              </>
            ) : (
              `${t(selected === 'BIKE' ? 'Confirm Moto' : 'Confirm Car')} · ${selected ? selectedFare.toLocaleString() : '—'} RWF`
            )}
          </button>

          <button onClick={() => setStep('select')} className="w-full text-center text-sm text-gray-400 py-1">
            {t('Change ride type')}
          </button>
        </div>
      </div>
    </div>
  );
}

// Resolves the pickup before the booking screen mounts: the one passed from
// the previous screen, otherwise a live GPS fix. There is no saved or default
// fallback; when no location can be had we say so and let the rider retry.
function RideOptionsGate() {
  const { t } = useLang();
  const router = useRouter();
  const params = useSearchParams();
  const lat = Number(params.get('pickupLat'));
  const lng = Number(params.get('pickupLng'));
  const passed = Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0;
  const live = useLivePickup(!passed);

  if (passed) {
    return <RideOptionsContent initialPickup={{ lat, lng }} initialAddress={params.get('pickupAddress') ?? t('Current location')} />;
  }
  if (live.status === 'ready' && live.pickup) {
    return <RideOptionsContent initialPickup={live.pickup} initialAddress={live.address ?? t('Current location')} />;
  }
  if (live.status === 'failed') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p role="alert" className="text-sm font-bold text-red-600">{t(LOCATION_ERROR_MESSAGE)}</p>
        <button onClick={live.retry} className="rounded-2xl bg-zana-primary px-6 py-3 font-black text-white">{t('Try again')}</button>
        <button onClick={() => router.back()} className="text-sm font-bold text-gray-500">{t('Go back')}</button>
      </div>
    );
  }
  return <ZanaLoading label="Getting your location" />;
}

export default function RideOptionsPage() {
  return (
    <Suspense fallback={<ZanaLoading label="Loading your ZANA experience" />}>
      <RideOptionsGate />
    </Suspense>
  );
}
