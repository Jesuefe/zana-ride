'use client';

import { Suspense, useEffect, useState, useRef } from 'react';
import { stampPhoto } from '../../lib/photoCapture';
import { fetchMyDriverProfile } from '../../lib/api/driver';
import { useRouter, useSearchParams } from 'next/navigation';
import { MapPin, Navigation, Package, ChevronRight, Check, X, MessageCircle, Phone, Copy } from 'lucide-react';
import { api } from '../../lib/api/client';
import DriverBottomNav from '../../components/DriverBottomNav';
import DriverMap from '../../components/DriverMap';
import { watchPosition, Coords } from '../../lib/location';
import { updateDriverLocation } from '../../lib/api/driver';
import { Browser } from '@capacitor/browser';
import { useLang } from '../../lib/LangContext';
import { io } from 'socket.io-client';
import { getToken } from '../../lib/api/client';
import DeliveryChatPanel from '../../components/DeliveryChatPanel';
import InAppCamera from '../../components/InAppCamera';
import MarketRunPanel from '../../components/MarketRunPanel';
import SlideToConfirm, { haptic, showTick } from '../../components/SlideToConfirm';
import { weightLabel, cashDue, formatDistanceShort } from '../../lib/deliveryInfo';

// Straight-line distance in meters — same small, self-contained pattern
// already used in a few other files in this app rather than a shared
// import, since it's just a few lines and has no other dependencies.
function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

// A safe fallback only — the real value is fetched from the backend on
// mount below, so it can be tuned per real-world GPS behavior in Kigali
// without needing to rebuild this app at all.
const DEFAULT_ARRIVAL_RADIUS_M = 200;

type ActiveDelivery = {
  id: string;
  status: string;
  trackingCode?: string | null;
  itemDescription: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  fee: number;
  customer?: { firstName: string | null; lastName: string | null; phone: string };
  merchant?: { businessName: string; businessAddress?: string; businessLat?: number; businessLng?: number };
  pickupContactName?: string | null;
  pickupPhone?: string | null;
  recipientName?: string | null;
  recipientPhone?: string | null;
  isMarketDelivery?: boolean;
  weight?: string | null;
  paymentMethod?: string | null;
  paid?: boolean;
  promoDiscount?: number | null;
  imageUrl?: string | null;
  distanceKm?: number | null;
};

function ActiveDeliveryContent() {
  const router = useRouter();
  const { dt } = useLang();
  const searchParams = useSearchParams();
  // Only ever set by the home screen's crash-recovery redirect — its
  // presence is what tells the driver "this wasn't a normal open, Zana
  // found and restored something for you" instead of leaving them to
  // notice the app still works and piece that together on their own.
  const [showRecoveredBanner, setShowRecoveredBanner] = useState(searchParams.get('recovered') === '1');
  const [delivery, setDelivery] = useState<ActiveDelivery | null>(null);
  const [coords, setCoords] = useState<Coords | null>(null);
  const [acting, setActing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [allActive, setAllActive] = useState<any[]>([]);
  const [photoStage, setPhotoStage] = useState<'pickup' | 'dropoff' | null>(null);
  const [uploading, setUploading] = useState(false);
  const [photoNote, setPhotoNote] = useState('');
  const [actionError, setActionError] = useState('');
  const [arrivalRadiusM, setArrivalRadiusM] = useState(DEFAULT_ARRIVAL_RADIUS_M);
  const [showChat, setShowChat] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  // Fetched once on load — if this ever fails, the hardcoded default above
  // keeps the safety check working exactly as before, just not tunable
  // until the next successful fetch.
  useEffect(() => {
    api.get<{ deliveryGeofenceRadiusMeters: number }>('/driver/config')
      .then(c => { if (c?.deliveryGeofenceRadiusMeters) setArrivalRadiusM(c.deliveryGeofenceRadiusMeters); })
      .catch(() => {});
  }, []);

  // Everything the rider is carrying, so they can switch between stops
  useEffect(() => {
    const load = () =>
      api.get<any[]>('/driver/deliveries/active/all')
        .then(r => setAllActive(Array.isArray(r) ? r : []))
        .catch(() => {});
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);

  // Ping position so the customer, merchant and admin can follow the parcel
  useEffect(() => {
    if (!navigator.geolocation) return;
    const ping = () =>
      navigator.geolocation.getCurrentPosition(
        p => { api.post('/driver/deliveries/position', {
          lat: p.coords.latitude, lng: p.coords.longitude,
        }).catch(() => {}); },
        () => {},
        { enableHighAccuracy: true, timeout: 8000 },
      );
    ping();
    const t = setInterval(ping, 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const load = () => api.get<ActiveDelivery | null>('/driver/deliveries/active')
      .then(d => { setDelivery(d); setLoading(false); })
      .catch(() => setLoading(false));
    load();
    const interval = setInterval(load, 5000);
    return () => clearInterval(interval);
  }, []);

  // The Test Lab can override the driver's backend GPS without changing the
  // physical phone GPS. Listen for that authoritative server-side position
  // so the delivery screen uses the same coordinates as the real tracking
  // pipeline. The normal phone GPS watcher remains as the fallback/live feed.
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    const socket = io(process.env.NEXT_PUBLIC_API_URL ?? 'https://zana.ajumalink.com', {
      auth: { token },
      transports: ['websocket'],
    });
    socket.on('driver:position', (data: { lat?: number; lng?: number }) => {
      if (typeof data?.lat !== 'number' || typeof data?.lng !== 'number') return;
      setCoords({ lat: data.lat, lng: data.lng });
    });
    return () => { socket.disconnect(); };
  }, []);

  useEffect(() => {
    const stop = watchPosition(c => {
      if (c) {
        setCoords(c);
        updateDriverLocation(c.lat, c.lng, c.accuracy).catch(() => {});
      }
    });
    return stop;
  }, []);

  const [copied, setCopied] = useState(false);

  // One short buzz the moment the rider reaches the stop, so they can look
  // up from the road and confirm.
  const arrivedKey = useRef('');
  useEffect(() => {
    if (!delivery || !coords) return;
    const pickupStage = delivery.status === 'COURIER_ASSIGNED';
    const t = pickupStage
      ? { lat: delivery.pickupLat, lng: delivery.pickupLng }
      : { lat: delivery.dropoffLat, lng: delivery.dropoffLng };
    const key = `${delivery.id}:${delivery.status}`;
    if (arrivedKey.current !== key && distanceMeters(coords.lat, coords.lng, t.lat, t.lng) <= arrivalRadiusM) {
      arrivedKey.current = key;
      try { navigator.vibrate?.([200, 100, 200]); } catch {}
    }
  }, [delivery?.id, delivery?.status, coords?.lat, coords?.lng, arrivalRadiusM]);

  // Downscale before upload — riders are often on a weak connection.
  const compress = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new window.Image();
        img.onload = () => {
          const max = 1000;
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('no canvas'));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.72));
        };
        img.onerror = reject;
        img.src = reader.result as string;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  // Goes through Capacitor's Camera plugin rather than a raw file input.
  // A file input hands control to the system camera app, and Android is
  // free to kill the WebView process while that app is in the foreground —
  // when control returns, the app restarted because its JS state was gone.
  // The Camera plugin is built specifically to survive that round trip.
  const runCapture = (stage: 'pickup' | 'dropoff') => {
    if (!delivery) return;
    setPhotoStage(stage);
    setPhotoNote('');
    setActionError('');
    setCameraOpen(true);
  };

  const handleCapturedPhoto = async (base64: string) => {
    if (!delivery || !photoStage) return;
    const stage = photoStage;
    setUploading(true);
    setPhotoNote('');
    setActionError('');
    try {
      const me = await fetchMyDriverProfile().catch(() => null);
      const name = (me as any)?.user?.firstName ? `${(me as any).user.firstName}` : 'Zana rider';
      const stamped = await stampPhoto(base64, name);
      await api.post(`/deliveries/${delivery.id}/photo/${stage}`, { imageBase64: stamped });
    } catch {
      // Proof photo is mandatory for advancing the delivery. The driver must
      // retry until the upload succeeds; cancellation and network failure
      // never silently advance the delivery state.
      setPhotoNote(dt('Upload failed. A photo is required before you can continue.'));
      setUploading(false);
      return;
    }
    setUploading(false);
    setPhotoStage(null);
    if (stage === 'pickup') await doPickup();
    else await doComplete();
  };

  const doPickup = async () => {
    if (!delivery) return;
    setActing(true);
    try {
      await api.post(`/driver/deliveries/${delivery.id}/pickup`);
    } catch (e: any) {
      // Was previously swallowed entirely — a rejected pickup (wrong
      // state, payment never confirmed, anything else) left the driver
      // staring at an unexplained stuck screen with no idea why nothing
      // happened.
      setActionError(e?.message || dt('Could not confirm pickup. Please try again.'));
      setActing(false);
      return;
    }
    haptic([35, 45, 90]);
    showTick(dt('Pickup confirmed'));
    const updated = await api.get<ActiveDelivery | null>('/driver/deliveries/active').catch(() => null);
    setDelivery(updated);
    setActing(false);
  };

  const doComplete = async () => {
    if (!delivery) return;
    setActing(true);
    try {
      await api.post(`/driver/deliveries/${delivery.id}/complete`);
    } catch (e: any) {
      setActionError(e?.message || dt('Could not confirm delivery. Please try again.'));
      setActing(false);
      return;
    }
    // Was unconditional — every single delivery completion sent the driver
    // home, even with more packages still waiting in the same batch. Pickup
    // already correctly stayed on this page and advanced to the next stop;
    // completion needs the exact same check before it can bounce home.
    haptic([35, 45, 90]);
    showTick(dt('Delivered'));
    const next = await api.get<ActiveDelivery | null>('/driver/deliveries/active').catch(() => null);
    setActing(false);
    if (next) {
      setDelivery(next);
    } else {
      router.push('/?delivered=1');
    }
  };

  // Both stages ask for a photo first.
  // Sliding opens the photo step; the tick and buzz come once the photo is
  // uploaded and the server has accepted the pickup or the delivery.
  const handlePickup = () => { runCapture('pickup'); return false; };
  const handleComplete = () => { runCapture('dropoff'); return false; };

  if (loading) return (
    <div className="flex items-center justify-center h-screen">
      <div className="w-6 h-6 border-2 border-zana-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (!delivery) return (
    <div className="flex flex-col items-center justify-center h-screen gap-3 p-6 text-center">
      <Package size={40} className="text-gray-200" />
      <p className="font-semibold text-gray-700">{dt('No active delivery')}</p>
      <button onClick={() => router.push('/deliveries')} className="bg-zana-primary text-white px-6 py-2.5 rounded-xl text-sm font-semibold">
        {dt('Browse deliveries')}
      </button>
    </div>
  );

  const isPickup = delivery.status === 'COURIER_ASSIGNED';
  const target = isPickup
    ? { lat: delivery.pickupLat, lng: delivery.pickupLng }
    : { lat: delivery.dropoffLat, lng: delivery.dropoffLng };

  // Previously the confirm button worked from anywhere at all, regardless
  // of whether the driver had actually reached the pickup or drop-off —
  // no check existed. If GPS hasn't resolved yet, don't block the driver
  // on that alone; only block once we genuinely know they're too far.
  const distanceToTarget = coords ? distanceMeters(coords.lat, coords.lng, target.lat, target.lng) : null;
  const closeEnough = distanceToTarget === null || distanceToTarget <= arrivalRadiusM;

  // Who the rider can phone right now: the pickup contact before pickup, the
  // receiver after it. Market orders keep using Zana chat only.
  const callNumber = delivery.isMarketDelivery
    ? null
    : (isPickup ? delivery.pickupPhone : delivery.recipientPhone) || null;
  const cash = cashDue(delivery);

  return (
    <div className="h-screen flex flex-col relative">
      {/* Other parcels this rider is carrying */}
      {allActive.length > 1 && (
        <div className="px-4 py-2 bg-white border-b border-gray-100">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
            {dt('Carrying')} {allActive.length} {dt('parcels')}
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
            {allActive.map((a: any, i: number) => {
              const isCurrent = a.id === delivery?.id;
              // Not tappable — this page never actually read the ?id= this
              // used to navigate to, so tapping a different parcel did
              // nothing at all despite looking interactive. The spec here
              // is explicit that Zana determines the next stop, not the
              // driver, so the honest fix is a clear display strip, not a
              // half-built manual-switch feature nothing asked for.
              return (
                <div
                  key={a.id}
                  className={`shrink-0 px-3 py-2 rounded-xl border-2 text-left ${
                    isCurrent ? 'border-zana-primary bg-zana-primary-light' : 'border-gray-100 bg-white'
                  }`}
                >
                  <p className="text-[10px] font-bold text-gray-400">
                    {dt('Stop')} {a.routeSequence ?? i + 1}
                  </p>
                  <p className={`text-xs font-bold line-clamp-1 max-w-32 ${
                    isCurrent ? 'text-zana-primary' : 'text-gray-800'
                  }`}>
                    {a.itemDescription}
                  </p>
                  <p className="text-[9px] text-gray-400">
                    {a.status === 'PICKED_UP' ? dt('On board') : dt('To collect')}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Uploading overlay */}
      {uploading && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/60">
          <div className="w-12 h-12 border-3 border-white/30 border-t-white rounded-full animate-spin mb-4" />
          <p className="text-white font-bold">{dt('Uploading photo…')}</p>
          <p className="text-white/60 text-xs mt-1">{dt('Proof of handling')}</p>
        </div>
      )}

      {cameraOpen && <InAppCamera onCapture={handleCapturedPhoto} onClose={() => { setCameraOpen(false); setPhotoStage(null); }} />}

      {photoNote && (
        <div className="fixed bottom-24 left-4 right-4 z-50 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          <p className="text-xs text-amber-800">{photoNote}</p>
        </div>
      )}

      {actionError && (
        <div className="fixed bottom-24 left-4 right-4 z-50 bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-start justify-between gap-3">
          <p className="text-xs text-red-800 flex-1">{actionError}</p>
          <button onClick={() => setActionError('')} className="text-red-400 text-xs font-bold shrink-0">✕</button>
        </div>
      )}

      {/* Shown once, only when this screen was reached via crash recovery
          rather than a normal open — using only real, currently-known
          data (the actual package ID and status), no invented ETA. */}
      {showRecoveredBanner && (
        <div className="absolute top-4 left-4 right-4 z-50 bg-white rounded-2xl shadow-2xl p-4 animate-fade-slide-up">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm font-bold text-gray-900">{dt('Active delivery restored')}</p>
              <p className="text-xs text-zana-muted mt-0.5">
                {delivery.trackingCode ?? delivery.itemDescription}
                {' · '}
                {isPickup ? dt('Status: To collect') : dt('Status: Picked up')}
                {' · '}
                {isPickup ? dt('Next stop: Pickup') : dt('Next stop: Customer')}
              </p>
            </div>
            <button
              onClick={() => setShowRecoveredBanner(false)}
              className="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center shrink-0"
              aria-label={dt('Dismiss')}
            >
              <X size={14} className="text-gray-500" />
            </button>
          </div>
        </div>
      )}

      {/* Map */}
      <div className="flex-shrink-0" style={{ height: '45%' }}>
        <DriverMap
          position={coords}
          target={target}
          navigationMode
          height="100%"
        />
      </div>

      {/* Bottom sheet */}
      <div className="flex-1 bg-white rounded-t-3xl -mt-4 overflow-y-auto shadow-2xl">
        <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mt-3 mb-4" />
        <div className="px-4 pb-24 space-y-3">

          {/* Progress */}
          <div className="flex items-center gap-2" aria-label={dt('Progress')}>
            {[dt('Assigned'), dt('Pickup'), dt('Delivered')].map((label, i) => {
              const current = isPickup ? 1 : 2;
              const done = i < current;
              const active = i === current;
              return (
                <div key={label} className="flex-1">
                  <div className={`h-1.5 rounded-full ${done ? 'bg-zana-primary' : active ? 'bg-amber-400' : 'bg-gray-200'}`} />
                  <p className={`text-[10px] mt-1 font-semibold ${done || active ? 'text-gray-700' : 'text-gray-400'}`}>{label}</p>
                </div>
              );
            })}
          </div>

          {/* Next stop */}
          <div className={`rounded-2xl px-4 py-3 flex items-center gap-3 ${isPickup ? 'bg-amber-50' : 'bg-zana-primary-light'}`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${isPickup ? 'bg-amber-100' : 'bg-zana-primary/20'}`}>
              {isPickup ? <MapPin size={18} className="text-amber-600" /> : <Navigation size={18} className="text-zana-primary" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className={`font-bold text-sm ${isPickup ? 'text-amber-800' : 'text-zana-primary'}`}>
                {isPickup ? dt('Go to pickup location') : dt('Deliver to customer')}
              </p>
              <p className="text-xs text-gray-600 mt-0.5">
                {isPickup ? delivery.pickupAddress : delivery.dropoffAddress}
              </p>
            </div>
            {distanceToTarget !== null && (
              <div className="text-right shrink-0">
                <p className={`text-base font-black ${closeEnough ? 'text-zana-primary' : 'text-gray-800'}`}>
                  {closeEnough ? dt('Arrived') : formatDistanceShort(distanceToTarget)}
                </p>
                {!closeEnough && <p className="text-[10px] text-gray-400">{dt('in a straight line')}</p>}
              </div>
            )}
          </div>

          {/* Quick actions: navigate, call, chat */}
          <div className="flex gap-2">
            <button
              onClick={async () => {
                const url = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=driving`;
                try {
                  await Browser.open({ url, presentationStyle: 'popover', toolbarColor: '#00A082' });
                } catch {
                  window.open(url, '_system');
                }
              }}
              className="flex-1 bg-zana-primary text-white font-bold py-3 rounded-xl text-sm flex items-center justify-center gap-1.5">
              <Navigation size={16} />
              {dt('Navigate')}
            </button>
            {callNumber && (
              <a href={`tel:${callNumber}`}
                className="flex-1 bg-white border-2 border-zana-primary text-zana-primary font-bold py-3 rounded-xl text-sm flex items-center justify-center gap-1.5">
                <Phone size={16} />
                {dt('Call')}
              </a>
            )}
            {!isPickup && delivery.isMarketDelivery && (
              <button type="button" onClick={() => setShowChat(true)}
                className="flex-1 bg-white border-2 border-zana-primary text-zana-primary font-bold py-3 rounded-xl text-sm flex items-center justify-center gap-1.5">
                <MessageCircle size={16} />
                {dt('Chat')}
              </button>
            )}
          </div>

          {/* Who to meet */}
          {isPickup && delivery.pickupPhone && (
            <div className="bg-amber-50 border border-amber-100 rounded-2xl px-4 py-3">
              <p className="text-xs text-amber-700">{dt('Pickup contact')}</p>
              <p className="font-semibold text-gray-900">{delivery.pickupContactName || dt('Pickup person')}</p>
              <p className="text-xs text-gray-600 mt-0.5">{delivery.pickupPhone}</p>
            </div>
          )}
          {!isPickup && !delivery.isMarketDelivery && delivery.recipientName && (
            <div className="bg-zana-primary-light border border-zana-primary/10 rounded-2xl px-4 py-3">
              <p className="text-xs text-zana-primary">{dt('Hand over to')}</p>
              <p className="font-semibold text-gray-900">{delivery.recipientName}</p>
            </div>
          )}

          {isPickup && delivery.isMarketDelivery && <MarketRunPanel deliveryId={delivery.id} />}

          {!isPickup && delivery.isMarketDelivery && (
            <div className="bg-zana-primary-light border border-zana-primary/10 rounded-2xl px-4 py-3">
              <p className="text-xs font-bold text-zana-primary">{dt('Pickup confirmed')}</p>
              <p className="text-xs text-gray-600 mt-0.5">{dt('Use Zana chat if you need to speak with the customer.')}</p>
            </div>
          )}

          {/* Package details */}
          <div className="bg-gray-50 rounded-2xl p-4">
            <div className="flex items-start gap-3">
              {delivery.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={delivery.imageUrl} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0 bg-gray-200" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-gray-500 uppercase mb-1">{dt('Package')}</p>
                <p className="font-semibold text-gray-900">{delivery.itemDescription}</p>
                {delivery.merchant && (
                  <p className="text-xs text-gray-400 mt-0.5">{dt('From:')} {delivery.merchant.businessName}</p>
                )}
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {weightLabel(delivery.weight) && (
                    <span className="text-[11px] font-semibold bg-white border border-gray-200 text-gray-600 rounded-full px-2 py-0.5">{dt(weightLabel(delivery.weight) as string)}</span>
                  )}
                  {typeof delivery.distanceKm === 'number' && delivery.distanceKm > 0 && (
                    <span className="text-[11px] font-semibold bg-white border border-gray-200 text-gray-600 rounded-full px-2 py-0.5">{delivery.distanceKm} km {dt('trip')}</span>
                  )}
                </div>
              </div>
            </div>
            {delivery.trackingCode && (
              <button
                type="button"
                onClick={() => {
                  try { navigator.clipboard?.writeText(delivery.trackingCode as string); } catch {}
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="mt-3 w-full flex items-center justify-between bg-white border border-gray-200 rounded-xl px-3 py-2">
                <span className="text-[10px] text-gray-400 uppercase">{dt('Tracking code')}</span>
                <span className="flex items-center gap-1.5 font-mono text-sm font-bold text-zana-primary">
                  {delivery.trackingCode}
                  {copied ? <Check size={14} /> : <Copy size={14} className="text-gray-400" />}
                </span>
              </button>
            )}
          </div>

          {/* Money */}
          {cash !== null ? (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
              <p className="text-xs font-bold text-amber-800">{dt('Cash payment')}</p>
              <p className="text-sm text-amber-900 mt-0.5">{dt('The customer pays you')} <span className="font-black">{cash.toLocaleString()} RWF</span> {dt('in cash')}</p>
            </div>
          ) : (
            <div className="bg-zana-primary-light rounded-2xl px-4 py-2.5">
              <p className="text-xs font-bold text-zana-primary">{dt('Already paid in the app — collect no money')}</p>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-sm text-gray-500">{dt('Your earnings')}</span>
            <span className="text-lg font-black text-zana-primary">{Math.round(delivery.fee * 0.85).toLocaleString()} RWF</span>
          </div>

          {/* Confirm stays pinned in view, above the bottom bar. */}
          <div className="sticky bg-white pt-2 pb-2 -mx-4 px-4 border-t border-gray-100" style={{ bottom: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }}>
            {!closeEnough && distanceToTarget !== null && (
              <p className="text-xs text-amber-600 text-center mb-2">
                {Math.round(distanceToTarget)}{dt('m away — move closer to confirm')}
              </p>
            )}
            {isPickup && (
              <SlideToConfirm
                label={dt('Slide to confirm pickup')}
                successLabel={dt('Pickup confirmed')}
                color="#E6A82E"
                disabled={!closeEnough}
                onComplete={() => handlePickup()}
              />
            )}
            {!isPickup && (
              <SlideToConfirm
                label={dt('Slide to confirm delivery')}
                successLabel={dt('Delivered')}
                disabled={!closeEnough}
                onComplete={() => handleComplete()}
              />
            )}
          </div>
        </div>
      </div>

      {showChat && <DeliveryChatPanel deliveryId={delivery.id} onClose={() => setShowChat(false)} />}

      <DriverBottomNav />
    </div>
  );
}

export default function ActiveDeliveryPage() {
  return (
    <Suspense fallback={null}>
      <ActiveDeliveryContent />
    </Suspense>
  );
}
