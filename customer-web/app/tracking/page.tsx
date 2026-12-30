'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Phone, Star, User, Navigation, MessageCircle, Motorbike, Volume2, VolumeX, Radar, MapPin } from 'lucide-react';
import ChatPanel from '../../components/ChatPanel';
import RatingModal from '../../components/RatingModal';
import RideTipCard from '../../components/RideTipCard';
import VoiceCall from '../../components/VoiceCall';
import { io } from 'socket.io-client';
import { getToken } from '../../lib/api/client';
import { fetchTrip, fetchTripGroup, cancelRide, ApiTrip } from '../../lib/api/trips';
import { api } from '../../lib/api/client';
import BrandedMap from '../../components/BrandedMap';
import TripCompleteBurst from '../../components/TripCompleteBurst';
import ReportModal from '../../components/ReportModal';
import { useShakeDetector, requestMotionPermission } from '../../lib/shake';
import { useLang } from '../../lib/LangContext';
import DriverSheet from '../../components/trip/DriverSheet';
import DriverAvatar from '../../components/trip/DriverAvatar';
import CarArt from '../../components/trip/CarArt';
import WaitGame from '../../components/trip/WaitGame';
import { haptic, startCallVibration, stopHaptic } from '../../lib/haptics';
import ZanaLoading from '../../components/ZanaLoading';
import TripSafety from '../../components/TripSafety';
import { AddStopSheet, AirportReturnCard, CancelReasonSheet, ContactDriverSheet, InviteFriendButton, RouteAndPaymentCards, WaitingBanner, WaitingInfoSheet, dropoffClock, isAirport } from '../../components/trip/TripSheets';
import { useDocLock } from '../../lib/useDocLock';

const STATUS_COPY: Record<string, string> = {
  SEARCHING_DRIVER: 'Finding your driver…',
  DRIVER_ASSIGNED: 'Driver assigned',
  DRIVER_EN_ROUTE: 'Driver is on the way',
  DRIVER_ARRIVED: 'Your driver has arrived',
  RIDE_IN_PROGRESS: 'On the way to your destination',
  RIDE_COMPLETED: 'Trip completed',
  NO_DRIVER_FOUND: 'No drivers available nearby',
  CUSTOMER_CANCELLED: 'Trip cancelled',
};

const ACTIVE_STATUSES = ['DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'];

function formatElapsed(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return minutes + ':' + seconds;
}

type GroupTrip = ApiTrip & { groupSeatIndex: number | null };

function DriverCard({ trip, seatLabel, onChat, onCall, onOpen, hasUnreadMessage }: { trip: ApiTrip; seatLabel?: string; onChat?: () => void; onCall?: () => void; onOpen?: () => void; hasUnreadMessage?: boolean }) {
  const { t } = useLang();
  const driver = trip.driver;
  if (!driver || trip.status === 'RIDE_COMPLETED') return null;
  // Previously the plate was just a small line of plain text at all
  // times — easy to miss exactly when it matters most: right before
  // getting into an unfamiliar car. Made prominent specifically once
  // the driver is actually en route or has arrived, with a direct
  // instruction rather than just displaying the number passively.
  const showPlateCheck = trip.status === 'DRIVER_EN_ROUTE' || trip.status === 'DRIVER_ARRIVED';
  return (
    <div className="mt-3">
      <div className="flex items-center gap-3 bg-gray-50 rounded-xl p-3">
        <div role={onOpen ? 'button' : undefined} tabIndex={onOpen ? 0 : undefined} onClick={onOpen} onKeyDown={onOpen ? (e) => { if (e.key === 'Enter') onOpen(); } : undefined} className={`flex flex-1 items-center gap-3 ${onOpen ? 'cursor-pointer' : ''}`}>
        {(driver as any).photoUrl ? (
          <img src={(driver as any).photoUrl} alt="" className="w-11 h-11 rounded-full object-cover border border-gray-100" />
        ) : (
          <DriverAvatar size={44} />
        )}
        <div className="flex-1">
          {seatLabel && <p className="text-[11px] font-semibold text-zana-primary">{seatLabel}</p>}
          <p className="text-sm font-semibold text-gray-900">{driver.user.firstName ?? t('Your driver')}</p>
          {!showPlateCheck && <p className="text-xs text-zana-muted">{driver.vehicle} · {driver.plate}</p>}
          <div className="flex items-center gap-2 text-xs text-zana-muted">
            <span className="flex items-center gap-0.5"><Star size={11} className="text-zana-secondary fill-zana-secondary" /> {driver.rating.toFixed(1)}</span>
            {(driver as any).totalTrips && <span>· {(driver as any).totalTrips} {t('rides')}</span>}
          </div>
        </div>
        <CarArt serviceType={trip.serviceType} driver={driver as any} width={64} className="shrink-0" />
        </div>
        <div className="flex items-center gap-2">
          {onChat && (
            <button
              onClick={onChat}
              className="relative w-9 h-9 rounded-full bg-zana-primary-light flex items-center justify-center"
            >
              <MessageCircle size={16} className="text-zana-primary" />
              {hasUnreadMessage && (
                <span className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-red-500 rounded-full border-2 border-white" />
              )}
            </button>
          )}
          {onCall && (
            <button
              onClick={onCall}
            className="w-9 h-9 rounded-full bg-green-100 flex items-center justify-center"
          >
            <Phone size={16} className="text-green-600" />
          </button>
        )}
      </div>
      </div>

      {showPlateCheck && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-3 mt-2">
          <p className="text-[11px] font-bold text-amber-800 uppercase tracking-wide mb-1">{t('Check before you get in')}</p>
          <p className="text-xs text-amber-700 mb-2">{t('Confirm this plate matches the car in front of you.')}</p>
          <div className="bg-white border-2 border-amber-400 rounded-lg py-2 text-center">
            <p className="text-2xl font-black tracking-widest text-gray-900">{driver.plate}</p>
            <p className="text-[10px] text-gray-500 mt-0.5">{driver.vehicle}</p>
          </div>
        </div>
      )}
      <TripSafety tripId={trip.id} status={trip.status} />
    </div>
  );
}

function TrackingContent() {
  const [refreshTick, setRefreshTick] = useState(0);
  const router = useRouter();
  const { t } = useLang();
  const params = useSearchParams();
  const tripId = params.get('tripId');
  const groupId = params.get('groupId');

  const [trip, setTrip] = useState<ApiTrip | null>(null);
  const [groupTrips, setGroupTrips] = useState<GroupTrip[]>([]);
  const [showReport, setShowReport] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [callNotice, setCallNotice] = useState('');
  const [showChat, setShowChat] = useState(false);
  // Previously there was no indication at all that a new message
  // arrived while the panel was closed — it only ever polled while
  // mounted. This tracks whether there's something unseen, using a ref
  // for the socket handler (which closes over state once) to check the
  // panel's current open/closed status without going stale.
  const [hasUnreadMessage, setHasUnreadMessage] = useState(false);
  const showChatRef = useRef(showChat);
  useEffect(() => { showChatRef.current = showChat; }, [showChat]);
  const [sosSent, setSosSent] = useState(false);
  const [showRating, setShowRating] = useState(false);
  const [showCall, setShowCall] = useState(false);
  const [callData, setCallData] = useState<{callId:string;roomName:string;wsUrl:string;token:string}|null>(null);
  const [incomingCallInfo, setIncomingCallInfo] = useState<{callId:string;driverName:string}|null>(null);
  const socketRef = useRef<any>(null);

  // [call polling moved below primaryTrip declaration]
  const [receiptShown, setReceiptShown] = useState(false);
  const [routeInfo, setRouteInfo] = useState<{ distanceText: string; durationText: string } | null>(null);
  const [routeDeviation, setRouteDeviation] = useState<{ offRoute: boolean; distanceMeters: number } | null>(null);
  const [driverEta, setDriverEta] = useState<{ durationText: string; distanceText: string } | null>(null);
  const [waitingSeconds, setWaitingSeconds] = useState(0);
  const [showContact, setShowContact] = useState(false);
  const [showDriverSheet, setShowDriverSheet] = useState(false);
  const [showAddStop, setShowAddStop] = useState(false);
  const [showCancelReason, setShowCancelReason] = useState(false);
  const [showWaitInfo, setShowWaitInfo] = useState(false);
  const [airportDismissed, setAirportDismissed] = useState(false);
  const [searchSeconds, setSearchSeconds] = useState(0);
  const [searchSoundOn, setSearchSoundOn] = useState(false);
  const searchSoundRef = useRef<HTMLAudioElement | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  const motionRequested = useRef(false);
  const previousRideStatusRef = useRef<string | null>(null);
  const callVibrationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const triggerSOS = () => {
    setShowReport(true);
    if (sosSent) return;
    setSosSent(true);
    // Fire immediately without waiting for GPS permission
    haptic('warning');
    api.post('/sos', { tripId: primaryTrip?.id }).catch(() => setSosSent(false));
    // Also try to get GPS and update with coordinates
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(pos => {
        api.post('/sos', {
          tripId: primaryTrip?.id,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        }).catch(() => {});
      }, () => {});
    }
  };

  useEffect(() => {
    if (!tripId && !groupId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        if (groupId) {
          const trips = await fetchTripGroup(groupId);
          if (!cancelled) {
            setGroupTrips(trips);
            const serverNow = trips[0]?.serverNow;
            if (serverNow) setServerOffsetMs(new Date(serverNow).getTime() - Date.now());
          }
        } else if (tripId) {
          const t = await fetchTrip(tripId);
          if (!cancelled) {
            setTrip(t);
            if (t.serverNow) setServerOffsetMs(new Date(t.serverNow).getTime() - Date.now());
          }
        }
      } catch {
        // retry on next tick
      }
    };
    poll();
    const interval = setInterval(poll, 3000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [tripId, groupId, refreshTick]);

  const isGroup = Boolean(groupId);
  // For a group, show the "primary" status as whichever moto is furthest
  // behind — the customer isn't fully picked up until every moto is ready.
  const primaryTrip = isGroup
    ? groupTrips.reduce<GroupTrip | null>((worst, t) => {
        if (!worst) return t;
        const order = ['SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS', 'RIDE_COMPLETED'];
        return order.indexOf(t.status) < order.indexOf(worst.status) ? t : worst;
      }, null)
    : trip;



  // [WebSocket handles incoming calls — see below]
  // WebSocket — incoming call from driver
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'https://zana.ajumalink.com';
    const socket = io(BASE, { auth: { token }, transports: ['websocket'] });
    socketRef.current = socket;

    // Incoming calls ring app-wide from IncomingCallHost (root layout).
    socket.on('call:accepted', async (data: { callId: string; roomName: string; wsUrl: string }) => {
      // Get our token and open call
      try {
        const res = await api.post<{ token: string; roomName: string; wsUrl: string }>(
          `/calls/${data.callId}/token`
        );
        setCallData({ callId: data.callId, roomName: res.roomName, wsUrl: res.wsUrl, token: res.token });
        setShowCall(true);
      } catch {
        setCallNotice(t('Could not join the call. Try calling again.'));
        setTimeout(() => setCallNotice(''), 4000);
      }
    });

    // Whatever ends a call on the other side must also clear our call
    // screen, otherwise it keeps showing "calling" after a decline or no answer.
    const endOutgoing = (msg?: string) => {
      setShowCall(false);
      setCallData(null);
      if (msg) { setCallNotice(msg); setTimeout(() => setCallNotice(''), 4000); }
    };
    socket.on('call:declined', () => endOutgoing(t('The driver declined the call.')));
    socket.on('call:missed', () => endOutgoing(t('No answer. Try again or use a direct call.')));
    socket.on('call:cancelled', () => endOutgoing());
    socket.on('call:ended', () => { setShowCall(false); setCallData(null); });
    socket.on('chat:message', () => {
      if (!showChatRef.current) setHasUnreadMessage(true);
    });

    // Driver cancelled the ride
    socket.on('trip:cancelled', (data: { message: string }) => {
      try { (window as any).__zanaRingtone?.pause(); } catch {}
      setShowCall(false);
      setIncomingCallInfo(null);
      setCancelNotice(data?.message ?? t('Your driver cancelled this ride'));
    });

    return () => { stopCallVibration(); socket.disconnect(); };
  }, []);

  // ── Driver → pickup ETA (only while driver is heading to the customer) ───
  useEffect(() => {
    const drv = primaryTrip?.driver as any;
    const drvLat = drv?.lastLat;
    const drvLng = drv?.lastLng;
    const st = primaryTrip?.status;
    const enRoute = st === 'DRIVER_ASSIGNED' || st === 'DRIVER_EN_ROUTE';

    if (!enRoute || drvLat == null || drvLng == null || !primaryTrip) {
      setDriverEta(null);
      return;
    }

    // Only trust the driver's location if it was reported in the last 2 minutes.
    // A stale fix would produce a wildly wrong "X mins away".
    const reportedAt = drv?.lastLocationAt ? new Date(drv.lastLocationAt).getTime() : 0;
    const isFresh = reportedAt > 0 && Date.now() - reportedAt < 120_000;
    if (!isFresh) {
      setDriverEta(null);
      return;
    }

    const calc = () => {
      const G = (window as any).google?.maps;
      if (!G) return;
      const svc = new G.DirectionsService();
      svc.route(
        {
          origin: new G.LatLng(drvLat, drvLng),
          destination: new G.LatLng(primaryTrip.pickupLat, primaryTrip.pickupLng),
          travelMode: G.TravelMode.DRIVING,
        },
        (res: any, status: any) => {
          if (status !== 'OK') { setDriverEta(null); return; }
          const leg = res.routes[0]?.legs[0];
          if (leg) {
            setDriverEta({ durationText: leg.duration.text, distanceText: leg.distance.text });
          }
        }
      );
    };

    calc();
    const t = setInterval(calc, 15000);
    return () => clearInterval(t);
  }, [primaryTrip?.driver?.lastLat, primaryTrip?.driver?.lastLng, primaryTrip?.status]);
  // Straight-line estimate, used when the map service has not answered (the old screen sat on "Calculating ETA…").
  const pickupEstimate = (() => {
    const drv = primaryTrip?.driver as any;
    const st0 = primaryTrip?.status;
    if (!primaryTrip || !drv || drv.lastLat == null || drv.lastLng == null) return null;
    if (st0 !== 'DRIVER_ASSIGNED' && st0 !== 'DRIVER_EN_ROUTE') return null;
    const at = drv.lastLocationAt ? new Date(drv.lastLocationAt).getTime() : 0;
    if (!at || Date.now() - at > 15 * 60_000) return null; // older fixes still give a rough idea; they show as "about"
    const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
    const dLat = rad(primaryTrip.pickupLat - drv.lastLat), dLng = rad(primaryTrip.pickupLng - drv.lastLng);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(drv.lastLat)) * Math.cos(rad(primaryTrip.pickupLat)) * Math.sin(dLng / 2) ** 2;
    const km = 2 * R * Math.asin(Math.sqrt(a));
    return { min: Math.max(1, Math.round(((km * 1.3) / 20) * 60)), km, approx: Date.now() - at > 180_000 };
  })();
  const status = primaryTrip?.status ?? 'SEARCHING_DRIVER';
  useDocLock('zana-lock-dispatch', status === 'SEARCHING_DRIVER');
  useEffect(() => {
    if (status !== 'SEARCHING_DRIVER') {
      setSearchSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setSearchSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [status, primaryTrip?.id]);

  // Search audio is opt-in: browsers require a real user gesture before sound
  // can play. The loop stops immediately when dispatch ends or the customer mutes.
  useEffect(() => {
    if (status !== 'SEARCHING_DRIVER' || !searchSoundOn) return;
    const audio = searchSoundRef.current;
    if (!audio) return;
    const playScan = () => {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    };
    const timer = setInterval(playScan, 8500);
    return () => {
      clearInterval(timer);
      audio.pause();
      audio.currentTime = 0;
    };
  }, [status, searchSoundOn, primaryTrip?.id]);

  const rideIsActive = ACTIVE_STATUSES.includes(status);

  // The phone may have been offline while the driver changed the ride state.
  // Haptics make the important transition visible even when the customer is
  // not looking directly at the screen.
  useEffect(() => {
    if (!primaryTrip) return;
    const previous = previousRideStatusRef.current;
    if (previous && previous !== status) {
      haptic(
        status === 'DRIVER_ARRIVED' || status === 'RIDE_COMPLETED'
          ? 'success'
          : 'ride'
      );
    }
    previousRideStatusRef.current = status;
  }, [status, primaryTrip?.id]);

  const stopCallVibration = useCallback(() => {
    if (callVibrationTimerRef.current) {
      clearInterval(callVibrationTimerRef.current);
      callVibrationTimerRef.current = null;
    }
    stopHaptic();
  }, []);

  useEffect(() => () => stopCallVibration(), [stopCallVibration]);
  const mapSource = isGroup ? groupTrips[0] : trip;

  useEffect(() => {
    if (rideIsActive && !motionRequested.current) {
      motionRequested.current = true;
      requestMotionPermission();
    }
  }, [rideIsActive]);

  useShakeDetector(
    useCallback(() => setShowReport(true), []),
    rideIsActive,
  );

  const rideInProgress = status === 'RIDE_IN_PROGRESS';

  useEffect(() => {
    const arrivedAt = primaryTrip?.arrivedAt;
    if (status !== 'DRIVER_ARRIVED' || !arrivedAt) {
      setWaitingSeconds(0);
      return;
    }

    const tick = () => {
      const now = Date.now() + serverOffsetMs;
      const startedAt = primaryTrip?.startedAt ? new Date(primaryTrip.startedAt).getTime() : null;
      const end = startedAt ?? now;
      setWaitingSeconds(Math.max(0, Math.floor((end - new Date(arrivedAt).getTime()) / 1000)));
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [status, primaryTrip?.arrivedAt, primaryTrip?.startedAt, serverOffsetMs]);

  const handleCancel = async () => {
    // Once a ride is actually under way it can't just be undone — the
    // button routes to reporting a problem instead (see the render below).
    if (rideInProgress) { setShowReport(true); return; }
    setShowCancelReason(true);
  };

  const doCancel = async (reason?: string) => {
    setShowCancelReason(false);
    setCancelError('');
    try {
      if (groupId) {
        await Promise.all(groupTrips.map((t) => cancelRide(t.id, reason)));
      } else if (tripId) {
        await cancelRide(tripId, reason);
      }
      router.push('/');
    } catch (e: any) {
      // A cancel that silently fails leaves someone standing at the
      // roadside believing a ride they don't want is no longer coming.
      setCancelError(e?.message?.includes('RIDE_ALREADY_IN_PROGRESS')
        ? t('This ride has already started — report a problem instead.')
        : t('Could not cancel. Try again.'));
    }
  };

  const showRouteBanner = status === 'DRIVER_EN_ROUTE' || status === 'RIDE_IN_PROGRESS';
  const allCompleted = isGroup && groupTrips.length > 0 && groupTrips.every((t) => t.status === 'RIDE_COMPLETED');

  // Show rating first when trip completes, then go to receipt
  useEffect(() => {
    if ((status === 'RIDE_COMPLETED' || allCompleted) && !receiptShown && primaryTrip) {
      setReceiptShown(true);
      // Show rating modal immediately
      setShowRating(true);
    }
  }, [status, allCompleted, receiptShown, primaryTrip?.id]);

  // Starts an in-app voice call with the driver (the number is never shown).
  const startCall = async () => {
    haptic('tap');
    const tripId = primaryTrip?.id;
    if (!tripId) return;
    try {
      const res = await api.post<{callId:string;roomName:string;wsUrl:string;token:string}>('/calls', { rideId: tripId });
      setCallData({ callId: res.callId, roomName: res.roomName, wsUrl: res.wsUrl, token: res.token });
      setShowCall(true);
    } catch (e: any) {
      console.error('[CALL] Failed to start call:', e?.message);
    }
  };

  // Plain phone call over the carrier network (uses airtime, shows numbers).
  const callDirect = async () => {
    haptic('tap');
    const tripId = primaryTrip?.id;
    if (!tripId) return;
    try {
      const res = await api.get<{ phone: string }>(`/calls/direct-number/${tripId}`);
      if (res?.phone) window.location.href = `tel:${res.phone}`;
    } catch {
      setCallNotice(t('Could not get the number right now. Try the in-app call.'));
      setTimeout(() => setCallNotice(''), 4000);
    }
  };

  return (
    <div className={status === 'SEARCHING_DRIVER' ? 'zana-tracking-page' : 'zana-page-enter zana-tracking-page'}>
      <TripCompleteBurst show={status === 'RIDE_COMPLETED' || allCompleted} title={t('Trip completed')} />
      {callNotice && (
        <div className="fixed top-4 left-4 right-4 z-[70] bg-gray-900 text-white text-sm text-center py-3 rounded-xl shadow-lg">
          {callNotice}
        </div>
      )}
      {status === 'SEARCHING_DRIVER' && (
        <section className="zana-dispatch-minimal" aria-live="polite" aria-label={t('Finding your driver')}>
          <header className="zana-dispatch-minimal-header">
            <img src="/zana-mark.svg" alt="Zana" />
            <span>ZANA</span>
            <button
              type="button"
              onClick={() => {
                if (searchSoundOn) {
                  setSearchSoundOn(false);
                } else {
                  const audio = searchSoundRef.current;
                  if (audio) {
                    audio.currentTime = 0;
                    audio.play().catch(() => {});
                  }
                  setSearchSoundOn(true);
                }
              }}
              aria-label={searchSoundOn ? t('Mute search sound') : t('Enable search sound')}
              aria-pressed={searchSoundOn}
              className="zana-dispatch-minimal-sound"
            >
              {searchSoundOn ? <Volume2 size={17} /> : <VolumeX size={17} />}
            </button>
          </header>
          <div className="zana-dispatch-minimal-content">
            <div className="zana-dispatch-minimal-spinner" aria-hidden="true">
              <span />
              <Motorbike size={25} strokeWidth={1.8} />
            </div>
            <p className="zana-dispatch-minimal-eyebrow">{t('ZANA RIDE')}</p>
            <h1>{t('Finding your ride')}</h1>
            <p className="zana-dispatch-minimal-copy">
              {searchSeconds < 18
                ? t('We are checking for available drivers near your pickup.')
                : searchSeconds < 120
                  ? t('We are still looking nearby. Your request remains active.')
                  : t('No rider is close right now. Our team is finding one for you personally. Please keep this screen open.')}
            </p>
            <div className="zana-dispatch-minimal-time">
              <span>{t('Searching nearby')}</span>
              <strong>{formatElapsed(searchSeconds)}</strong>
            </div>
            <div className="zana-dispatch-minimal-note">
              {t('Your driver and live location will appear here once a driver accepts.')}
            </div>
          </div>
          <footer className="zana-dispatch-minimal-footer">
            {cancelError && <p role="alert" style={{ margin: '0 0 8px', color: '#dc2626', fontSize: 12, fontWeight: 700, textAlign: 'center' }}>{cancelError}</p>}
            <button type="button" onClick={handleCancel}>{t('Cancel ride')}</button>
            <p>{t('Please keep this screen open while we search.')}</p>
          </footer>
          <audio ref={searchSoundRef} src="https://sfxmint.com/dl/sci-fi-scan-01.mp3" preload="auto" />
        </section>
      )}
      <div className="relative">
        {mapSource ? (
          <BrandedMap
            origin={{ lat: mapSource.pickupLat, lng: mapSource.pickupLng }}
            destination={{ lat: mapSource.destinationLat, lng: mapSource.destinationLng }}
            driverPosition={
              primaryTrip?.driver?.lastLat != null && primaryTrip?.driver?.lastLng != null
                ? { lat: primaryTrip.driver.lastLat, lng: primaryTrip.driver.lastLng }
                : null
            }
            vehicleType={mapSource.serviceType === 'BIKE' ? 'BIKE' : 'ECONOMY'}
            arrived={status === 'DRIVER_ARRIVED'}
            onRouteInfo={setRouteInfo}
            onRouteDeviation={setRouteDeviation}
            navigationStart={
              primaryTrip?.driver?.lastLat != null && primaryTrip?.driver?.lastLng != null
                ? { lat: primaryTrip.driver.lastLat, lng: primaryTrip.driver.lastLng }
                : null
            }
            navigationDestination={
              status === 'DRIVER_ASSIGNED' || status === 'DRIVER_EN_ROUTE'
                ? { lat: mapSource.pickupLat, lng: mapSource.pickupLng }
                : { lat: mapSource.destinationLat, lng: mapSource.destinationLng }
            }
            height={224}
          />
        ) : (
          <div className="h-56 bg-zana-primary-light" />
        )}

        {showRouteBanner && (
          <div className={"zana-glass-status absolute top-4 left-4 right-24 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs shadow animate-fade-slide-up " + (routeDeviation?.offRoute ? 'bg-red-50 text-red-800' : 'bg-white text-gray-900')}>
            <Navigation size={13} className={routeDeviation?.offRoute ? 'text-red-600 shrink-0' : 'text-zana-primary shrink-0'} />
            <span className="truncate">{routeDeviation?.offRoute ? t('Driver appears to be off the recommended route') : t('Driver is following the recommended route')}</span>
          </div>
        )}

        <button
          onClick={triggerSOS}
          className="zana-glass-control absolute top-4 right-4 flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-full text-xs font-bold text-zana-error shadow"
        >
          <AlertTriangle size={13} /> SOS
        </button>
      </div>

      <div className="p-5">
        <h2 className="font-semibold text-lg text-gray-900">
          {isGroup && !allCompleted ? `${groupTrips.length} ${t('motos')} · ` : ''}
          {allCompleted ? t('All trips completed') : t(STATUS_COPY[status] ?? status)}
        </h2>
        {status === 'SEARCHING_DRIVER' && (
          <audio ref={searchSoundRef} src="https://sfxmint.com/dl/sci-fi-scan-01.mp3" preload="auto" />
        )}

        {status === 'NO_DRIVER_FOUND' && (
          <section className="mt-4 overflow-hidden rounded-[28px] border border-amber-200 bg-gradient-to-br from-[#fff8e8] via-white to-[#f0fbf6] p-5 text-center shadow-[0_12px_35px_rgba(120,80,0,0.06)]" aria-live="polite">
            <div className="relative mx-auto mb-4 grid h-28 w-28 place-items-center" aria-hidden="true">
              <span className="absolute inset-0 rounded-full border border-dashed border-amber-300 animate-[spin_16s_linear_infinite]" />
              <span className="absolute inset-3 rounded-full border border-amber-200" />
              <span className="absolute inset-6 rounded-full bg-amber-50" />
              <span className="relative grid h-12 w-12 place-items-center rounded-2xl bg-[#ffc244] text-[#173b31] shadow-lg">
                <Motorbike size={25} />
              </span>
              <span className="absolute -right-0.5 top-4 rounded-full bg-white px-2 py-1 text-[9px] font-black text-amber-700 shadow">?</span>
              <span className="absolute bottom-1 left-1 rounded-full bg-white px-2 py-1 text-[9px] font-bold text-[#008b70] shadow">Z</span>
            </div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-700">{t('The search is taking a breather')}</p>
            <h3 className="mt-1 text-lg font-black text-gray-900">{t('No ride professional found just yet')}</h3>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-gray-600">{t('Looks like our nearby drivers are busy right now. Your request could not be matched this time. Try again shortly or choose a pickup point on a busier street.')}</p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-3 py-2 text-[11px] font-semibold text-gray-500 ring-1 ring-amber-100">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              {t('A little patience can go a long way.')}
            </div>
          </section>
        )}

        {/* Driver on the way — show how far away they are */}
        {(driverEta || pickupEstimate) && (
          <div className="flex items-center gap-2 mt-2 bg-zana-primary-light rounded-2xl px-4 py-2.5 w-fit">
            <div className="w-2 h-2 rounded-full bg-zana-primary animate-pulse" />
            <div>
              <span className="text-base font-black text-zana-primary">
                {t('Pick-up in')} {driverEta ? driverEta.durationText : `${pickupEstimate!.approx ? '~' : ''}${pickupEstimate!.min} min`}
              </span>
              <span className="text-xs text-gray-500 ml-1.5">· {driverEta ? driverEta.distanceText : `${pickupEstimate!.km.toFixed(1)} km`}</span>
            </div>
          </div>
        )}
        {(status === 'DRIVER_ASSIGNED' || status === 'DRIVER_EN_ROUTE' || status === 'DRIVER_ARRIVED') && primaryTrip?.pickupAddress && (
          <div className="mt-3 rounded-2xl border border-gray-100 p-3">
            <p className="text-xs text-zana-muted">{t('Pick-up spot')}</p>
            <p className="text-sm font-bold text-gray-900">{t('Meet at your pick-up spot on')} {primaryTrip.pickupAddress}</p>
          </div>
        )}
        {rideIsActive && routeInfo && !driverEta && (
          <div className="flex items-center gap-2 mt-2">
            <span className="text-lg font-bold text-zana-primary">{routeInfo.durationText}</span>
            <span className="text-xs text-zana-muted">· {routeInfo.distanceText} {t('remaining')}{rideInProgress && dropoffClock(routeInfo.durationText) ? ` · ${t('Drop-off at')} ${dropoffClock(routeInfo.durationText)}` : ''}</span>
          </div>
        )}
        {rideIsActive && !routeInfo && !pickupEstimate && !driverEta && primaryTrip?.driver && (
          <p className="text-sm text-zana-primary font-semibold mt-1">{status === 'RIDE_IN_PROGRESS' ? t('On your way') : t('Your driver is on the way')}</p>
        )}
        {rideIsActive && (
          <p className="text-xs text-zana-muted mt-1">{t('Shake your phone anytime to report a safety concern.')}</p>
        )}
        {rideInProgress && !isGroup && primaryTrip?.id && primaryTrip.driver && (
          <RideTipCard tripId={primaryTrip.id} driverName={primaryTrip.driver.user?.firstName ?? t('your driver')} />
        )}

        {status === 'DRIVER_ARRIVED' && primaryTrip?.arrivedAt && (
          <WaitingBanner
            seconds={waitingSeconds}
            freeSeconds={Math.max(0, (primaryTrip.waitingPolicy?.freeWaitingMinutes ?? 10) * 60)}
            onOpen={() => setShowWaitInfo(true)}
          />
        )}

        {isGroup
          ? groupTrips.map((t) => (
              <DriverCard key={t.id} trip={t} seatLabel={`Moto ${t.groupSeatIndex} · ${STATUS_COPY[t.status] ?? t.status}`} hasUnreadMessage={hasUnreadMessage} onChat={() => { setShowChat(true); setHasUnreadMessage(false); }} onCall={async () => {
                haptic('tap');
                const tripId = primaryTrip?.id;
                if (!tripId) return;
                try {
                  const res = await api.post<{callId:string;roomName:string;wsUrl:string;token:string}>(
                    '/calls', { rideId: tripId }
                  );
                  setCallData({ callId: res.callId, roomName: res.roomName, wsUrl: res.wsUrl, token: res.token });
                  setShowCall(true);
                } catch (e: any) {
                  console.error('[CALL] Failed to start call:', e?.message);
                }
              }} />
            ))
          : trip && <DriverCard trip={trip} hasUnreadMessage={hasUnreadMessage} onOpen={() => setShowDriverSheet(true)} onChat={() => { setShowChat(true); setHasUnreadMessage(false); }} onCall={() => setShowContact(true)} />}

        {!isGroup && (status === 'DRIVER_ASSIGNED' || status === 'DRIVER_EN_ROUTE') && <WaitGame />}

        {!isGroup && primaryTrip && rideIsActive && (
          <>
            <RouteAndPaymentCards trip={primaryTrip} onAddStop={() => setShowAddStop(true)} onChanged={() => setRefreshTick(n => n + 1)} />
            {isAirport(primaryTrip.destinationAddress) && !airportDismissed && (
              <AirportReturnCard onSchedule={() => router.push('/schedule')} onDismiss={() => setAirportDismissed(true)} />
            )}
            <div className="mt-3"><InviteFriendButton /></div>
          </>
        )}

        {cancelError && <p className="text-xs text-zana-error text-center mt-4">{cancelError}</p>}

        <button
          onClick={status === 'RIDE_COMPLETED' || allCompleted ? () => setShowRating(true) : handleCancel}
          className={`w-full mt-6 py-3.5 rounded-xl font-semibold transition-transform active:scale-[0.98] ${
            status === 'RIDE_COMPLETED' || allCompleted
              ? 'bg-zana-primary text-white'
              : rideInProgress
                ? 'border border-zana-error text-zana-error'
                : 'border border-zana-primary text-zana-primary'
          }`}
        >
          {status === 'RIDE_COMPLETED' || allCompleted
            ? t('Rate your ride')
            : rideInProgress
              ? t('Report a problem')
              : t('Cancel Ride')}
        </button>
      </div>

      {showReport && primaryTrip && (
        <ReportModal tripId={primaryTrip.id} onClose={() => setShowReport(false)} />
      )}
      {showRating && primaryTrip && (
        <RatingModal
          tripId={primaryTrip.id}
          driverName={primaryTrip.driver?.user?.firstName ?? t('your driver')}
          onClose={() => {
            setShowRating(false);
            router.push(`/receipt?tripId=${primaryTrip.id}`);
          }}
        />
      )}
      {showCall && callData && (
        <VoiceCall
          incomingCallId={callData.callId}
          roomName={callData.roomName}
          wsUrl={callData.wsUrl}
          token={callData.token}
          participantLabel={primaryTrip?.driver?.user?.firstName ?? t('Driver')}
          onClose={() => { setShowCall(false); setCallData(null); }}
        />
      )}

      {/* ── Driver cancelled ────────────────────────────────────────── */}
      {cancelNotice && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center px-8 bg-white">
          <div className="w-20 h-20 rounded-full bg-red-50 flex items-center justify-center mb-5">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2">
              <circle cx="12" cy="12" r="10" /><path d="M15 9l-6 6M9 9l6 6" />
            </svg>
          </div>
          <p className="text-xl font-black text-gray-900 mb-2">{t('Ride cancelled')}</p>
          <p className="text-sm text-gray-500 text-center mb-6">{cancelNotice}</p>
          <button onClick={() => router.replace('/')}
            className="bg-zana-primary text-white font-bold px-8 py-3 rounded-2xl">
            {t('Book another ride')}
          </button>
        </div>
      )}

      {showCancelReason && <CancelReasonSheet late={['DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED'].includes(status)} onClose={() => setShowCancelReason(false)} onConfirm={doCancel} />}
      {showAddStop && primaryTrip && <AddStopSheet trip={primaryTrip} onClose={() => setShowAddStop(false)} onRequested={() => setRefreshTick(n => n + 1)} />}
      {showDriverSheet && primaryTrip?.driver && (
        <DriverSheet driver={primaryTrip.driver as any} serviceType={primaryTrip.serviceType} onClose={() => setShowDriverSheet(false)} onChat={() => { setShowChat(true); setHasUnreadMessage(false); }} onCall={() => setShowContact(true)} />
      )}
      {showContact && <ContactDriverSheet onCallDirect={callDirect} onClose={() => setShowContact(false)} onChat={() => { setShowChat(true); setHasUnreadMessage(false); }} onCall={startCall} />}
      {showWaitInfo && <WaitingInfoSheet onClose={() => setShowWaitInfo(false)} freeMinutes={primaryTrip?.waitingPolicy?.freeWaitingMinutes ?? 10} perMinute={primaryTrip?.waitingPolicy?.waitingPerMinute ?? 100} />}

      {showChat && primaryTrip && (
        <ChatPanel context="trip" contextId={primaryTrip.id} onClose={() => setShowChat(false)} />
      )}
    </div>
  );
}

export default function TrackingPage() {
  return (
    <Suspense fallback={<ZanaLoading label="Loading your ZANA experience" />}>
      <TrackingContent />
    </Suspense>
  );
}
