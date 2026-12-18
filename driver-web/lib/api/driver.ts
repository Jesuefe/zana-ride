import { api } from './client';
import { ApiError } from './client';

export type DriverProfile = {
  id: string;
  vehicle: string;
  plate: string;
  serviceType: 'BIKE' | 'ECONOMY' | 'COMFORT';
  approvalStatus: string;
  onlineStatus: 'OFFLINE' | 'ONLINE' | 'BUSY';
  rating: number;
  user: { firstName: string | null; lastName: string | null; phone: string };
};

export type DriverTrip = {
  id: string;
  status: string;
  estimatedFare: number;
  serviceType?: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  stopAddress?: string | null;
  stopLat?: number | null;
  stopLng?: number | null;
  // REQUESTED, ACCEPTED, ARRIVED, DONE, DECLINED, CANCELLED, SKIPPED
  stopStatus?: string | null;
  stopExtraFare?: number;
  stopArrivedAt?: string | null;
  customer: { firstName: string | null; lastName: string | null; phone: string; role?: string };
};


export type DriverZone = {
  id: string;
  name: string;
  miniZone: string;
  city: string;
  district: string | null;
  mainZone: string | null;
  parentZoneId: string | null;
};

export async function fetchDriverZone(lat: number, lng: number) {
  return api.get<{ serviceable: boolean; zone: DriverZone | null }>(
    `/service-areas/check?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
  );
}

export async function fetchMyDriverProfile() {
  return api.get<DriverProfile>('/driver/me');
}

export async function goOnline() {
  const result = await api.patch<DriverProfile & { sessionId: string }>('/driver/go-online');
  // Stored so this device's own location pings can identify themselves —
  // see updateDriverLocation below for what this actually protects.
  try { localStorage.setItem('zana_driver_session_id', result.sessionId); } catch {}
  return result;
}

export async function goOffline() {
  const sessionId = (() => { try { return localStorage.getItem('zana_driver_session_id'); } catch { return null; } })();
  const result = await api.patch<DriverProfile>('/driver/go-offline', { sessionId });
  try { localStorage.removeItem('zana_driver_session_id'); } catch {}
  return result;
}

export async function triggerSOS(tripId?: string, coords?: { lat: number; lng: number }) {
  return api.post<{ accepted: boolean; id?: string }>('/sos', {
    ...(tripId ? { tripId } : {}),
    ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
  });
}

// A normal fetch() call made from inside a backgrounded WebView gets
// throttled by Android after about 5 minutes — this is a real, documented
// limitation, not a guess, confirmed by Capacitor's own maintainers and the
// background-geolocation plugin's own README. A driver whose screen has
// locked or who has switched to another app would silently stop updating
// their position exactly when it matters most. Routing this one call
// through Capacitor's native HTTP bridge instead avoids that throttling
// entirely — every other API call in the app is untouched and keeps using
// plain fetch, so this doesn't risk the wider regressions some Capacitor
// versions have had when native HTTP is patched in globally.
export async function updateDriverLocation(lat: number, lng: number, accuracy?: number | null) {
  // Identifies this specific device's session to the backend — if a
  // second device has since gone online on the same account, this
  // value is now stale there, and the ping below gets rejected. See
  // handleSessionSuperseded in app/page.tsx for what happens next.
  let sessionId: string | null = null;
  try { sessionId = localStorage.getItem('zana_driver_session_id'); } catch {}

  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.isNativePlatform()) {
      const { CapacitorHttp } = await import('@capacitor/core');
      const { getToken, API_BASE_URL } = await import('./client');
      const token = getToken();
      const response = await CapacitorHttp.post({
        url: `${API_BASE_URL}/driver/location`,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        data: { lat, lng, sessionId, accuracy: accuracy ?? undefined },
      });
      if (response.status === 403) throw new ApiError('SESSION_SUPERSEDED', 403);
      return;
    }
  } catch (e) {
    if (e instanceof ApiError && e.message === 'SESSION_SUPERSEDED') throw e;
    // Fall through to the normal path below — a browser tab (no native
    // bridge available at all) is expected to land here every time.
  }
  return api.post('/driver/location', { lat, lng, sessionId, accuracy: accuracy ?? undefined });
}

export async function fetchSearchingTrips() {
  return api.get<DriverTrip[]>('/driver/rides/searching');
}

export type RideOffer = {
  id: string;
  tripId: string;
  distanceKm: number;
  offeredAt: string;
  expiresAt: string;
  /** How many other drivers can see this ride right now. */
  offeredToOthers?: number;
  trip: DriverTrip;
};

// Replaces the old shared-list polling above with the driver's own real,
// individual offers — each one exists whether or not the app happens to
// be open to see it, rather than just whatever's currently in a shared
// list at the moment of asking.
export async function fetchMyOffers() {
  return api.get<RideOffer[]>('/driver/rides/offers');
}

export async function declineOffer(offerId: string) {
  return api.post(`/driver/rides/offers/${offerId}/decline`);
}

export async function fetchMyActiveTrip() {
  return api.get<DriverTrip | null>('/driver/rides/active');
}

export async function fetchRecentlyCompletedRide() {
  return api.get<{ id: string; fare: number; paymentMethod: string; driverEarnings: number } | null>(
    '/driver/recently-completed-ride'
  );
}

// Fire-and-forget by design — a logging call must never be able to block
// or break the actual recovery flow it's just there to help debug later.
export function logRecoveryEvent(event: string, rideId?: string, rideStatus?: string) {
  api.post('/driver/recovery-event', { event, rideId, rideStatus }).catch(() => {});
}

export async function acceptTrip(tripId: string) {
  return api.post<DriverTrip>(`/driver/rides/${tripId}/accept`);
}

export async function declineTrip(tripId: string, reason: string) {
  return api.post<DriverTrip>(`/driver/rides/${tripId}/decline`, { reason });
}

export async function arriveAtPickup(tripId: string) {
  return api.post<DriverTrip>(`/driver/rides/${tripId}/arrive`);
}

export async function startTrip(tripId: string, pin?: string) {
  return api.post<DriverTrip>(`/driver/rides/${tripId}/start`, pin ? { pin } : {});
}

export async function completeTrip(tripId: string) {
  return api.post<DriverTrip>(`/driver/rides/${tripId}/complete`);
}

export async function fetchEarnings() {
  return api.get<{ todayEarnings: number; weekEarnings: number; totalEarnings: number; totalTrips: number; totalDeliveries: number; walletBalance: number }>('/driver/earnings');
}

export async function updateDriverMode(mode: 'RIDES' | 'DELIVERIES' | 'BOTH') {
  return api.patch<{ driverMode: string }>('/driver/mode', { mode });
}

export type PendingDelivery = {
  id: string;
  /** How many other drivers can see this job right now. */
  offeredToOthers?: number;
  itemDescription: string;
  weight: string;
  imageUrl: string | null;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  fee: number;
  distanceKm: number;
  customer?: { firstName: string | null } | null;
  merchant?: { businessName: string } | null;
};

export async function fetchPendingDeliveries(lat: number, lng: number) {
  return api.get<PendingDelivery[]>(`/driver/deliveries/pending?lat=${lat}&lng=${lng}`);
}

export async function acceptDelivery(id: string) {
  return api.post(`/driver/deliveries/${id}/accept`);
}

// The rider said no: the server keeps this job from ever coming back to them.
export async function declineDelivery(id: string) {
  return api.post(`/driver/deliveries/${id}/decline`);
}

export async function answerStop(tripId: string, action: 'accept' | 'decline' | 'arrive' | 'depart') {
  return api.post<DriverTrip>(`/driver/rides/${tripId}/stop/${action}`);
}

export async function fetchTrafficSharing() {
  return api.get<{ enabled: boolean; since: string | null }>('/driver/traffic-sharing');
}

export async function saveTrafficSharing(enabled: boolean) {
  return api.post<{ enabled: boolean; since: string | null }>('/driver/traffic-sharing', { enabled });
}
