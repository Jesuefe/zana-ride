import { api } from './client';

export type ServiceType = 'BIKE' | 'ECONOMY' | 'COMFORT';

export type SurgeInfo = { multiplier: number; reason: string | null; label: string | null; zoneId: string | null; zoneName: string | null; endsInMinutes?: number | null };
export type RideEstimateResponse = { distanceKm: number; durationMinutes: number; fare: number; baseFare?: number; surge?: SurgeInfo };

export async function estimateRide(
  pickup: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  serviceType: ServiceType,
) {
  return api.post<RideEstimateResponse>('/rides/estimate', { serviceType, pickup, destination });
}


export async function validateRidePromo(code: string, serviceType: ServiceType, amount: number) {
  return api.post<{ code: string; discountAmount: number; originalAmount: number; payableAmount: number }>('/rides/promo/validate', {
    code, serviceType, amount,
  });
}

export type ApiTrip = {
  id: string;
  status: string;
  serviceType: ServiceType;
  estimatedFare: number;
  finalFare?: number | null;
  driverId: string | null;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  requestedAt: string;
  arrivedAt?: string | null;
  stopAddress?: string | null;
  stopLat?: number | null;
  stopLng?: number | null;
  // REQUESTED, ACCEPTED, ARRIVED, DONE, DECLINED, CANCELLED, SKIPPED
  stopStatus?: string | null;
  stopExtraFare?: number;
  stopArrivedAt?: string | null;
  stopWaitFee?: number;
  startedAt?: string | null;
  completedAt?: string | null;
  serverNow?: string;
  waitingPolicy?: {
    freeWaitingMinutes: number;
    waitingPerMinute: number;
  };
  groupId?: string | null;
  groupSeatIndex?: number | null;
  driver?: {
    id: string;
    user: { firstName: string | null; phone?: string | null };
    vehicle: string;
    plate: string;
    rating: number;
    lastLat: number | null;
    lastLng: number | null;
  } | null;
};

export async function createRide(data: {
  serviceType: ServiceType;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  paymentMethod?: string;
  expectedFare?: number;
  promoCode?: string;
  businessId?: string;
}) {
  return api.post<ApiTrip>('/rides', data);
}

// Books multiple motos at once for a group — each gets its own independent
// trip and driver, but they share a groupId so the tracking screen can show
// them together.
export async function createRideGroup(
  data: {
    serviceType: ServiceType;
    pickupAddress: string;
    pickupLat: number;
    pickupLng: number;
    destinationAddress: string;
    destinationLat: number;
    destinationLng: number;
  },
  count: number,
) {
  return api.post<(ApiTrip & { groupId: string | null; groupSeatIndex: number | null })[]>('/rides', {
    ...data,
    count,
  });
}

export async function fetchTripGroup(groupId: string) {
  return api.get<(ApiTrip & { groupId: string | null; groupSeatIndex: number | null })[]>(`/rides/group/${groupId}`);
}


export const ACTIVE_RIDE_STATUSES = new Set([
  'SEARCHING_DRIVER',
  'DRIVER_ASSIGNED',
  'DRIVER_EN_ROUTE',
  'DRIVER_ARRIVED',
  'RIDE_IN_PROGRESS',
]);

/**
 * Recover the customer's server-side ride after an app restart, lost network,
 * token refresh, or device going offline. The server is authoritative: the
 * local device never creates a replacement ride during recovery.
 */
export async function recoverActiveRide() {
  const history = await api.get<ApiTrip[]>('/rides/history');
  const active = Array.isArray(history)
    ? history.find((ride) => ACTIVE_RIDE_STATUSES.has(ride?.status))
    : null;
  if (!active) return null;
  return active;
}

export async function fetchTrip(id: string) {
  return api.get<ApiTrip>(`/rides/${id}`);
}

export async function cancelRide(id: string, reason?: string) {
  return api.post<ApiTrip>(`/rides/${id}/cancel`, reason ? { reason } : {});
}

export async function reportRide(id: string, reason: string, details?: string) {
  return api.post<{ id: string }>(`/rides/${id}/report`, { reason, details });
}

export async function fetchWallet() {
  return api.get<{ balance: number; transactions: { id: string; amount: number; reference: string | null; createdAt: string; status: string }[] }>(
    '/wallet/me',
  );
}

export async function initiateMomoTopUp(phone: string, amount: number, otp?: { pinId: string; pin: string }) {
  return api.post<{ ref?: string; status: string; otpRequired?: boolean; pinId?: string }>('/wallet/top-up/momo', {
    phone, amount, ...(otp ? { otpPinId: otp.pinId, otpPin: otp.pin } : {}),
  });
}

export async function checkMomoTopUpStatus(ref: string) {
  return api.get<{ status: string; balance?: number }>(`/wallet/top-up/momo/${ref}/status`);
}

export type NearbyDriver = {
  id: string;
  lat: number;
  lng: number;
  serviceType: ServiceType;
  distanceKm: number;
};

// Real available drivers near the passenger, straight from the database —
// replaces the simulated markers we were scattering on the map before.
export async function fetchNearbyDrivers(lat: number, lng: number, serviceType: ServiceType, radiusKm = 5) {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    serviceType,
    radiusKm: String(radiusKm),
  });
  return api.get<NearbyDriver[]>(`/drivers/nearby?${params.toString()}`);
}

export type FareConfig = {
  serviceType: ServiceType;
  base: number;
  perKm: number;
  perMin: number;
  bookingFee: number;
  minimum: number;
};

export async function fetchFares() {
  return api.get<FareConfig[]>('/fares');
}

// Marketplace types for food/gifts ordering
export type MarketplaceMerchant = {
  id: string;
  businessName: string;
  branch: string | null;
  category: string;
  products: MarketplaceProduct[];
};

export type MarketplaceProduct = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  imageUrl: string | null;
  category: string;
  available: boolean;
};

export async function fetchMarketplace(category?: string) {
  const q = category ? `?category=${category}` : '';
  return api.get<MarketplaceMerchant[]>(`/marketplace${q}`);
}

export async function createOrder(data: {
  merchantId: string;
  items: { productId: string; quantity: number }[];
  dropoffAddress?: string;
  dropoffLat?: number;
  dropoffLng?: number;
  locationCode?: string;
  receiverPhone?: string;
  note?: string;
  paymentMethod?: string;
}) {
  return api.post<any>('/orders', data);
}

export async function fetchMyOrders() {
  return api.get<any[]>('/orders');
}

export async function fetchReplacementOptions(orderId: string, itemId: string) {
  return api.get<any[]>(`/orders/${orderId}/items/${itemId}/replacement-options`);
}

export async function resolveUnavailableItem(
  orderId: string,
  itemId: string,
  action: 'REFUND' | 'REPLACE' | 'REMOVE',
  replacementProductId?: string,
) {
  return api.post<any>(`/orders/${orderId}/items/${itemId}/availability-choice`, {
    action,
    replacementProductId,
  });
}

export type StopQuote = { extraFare: number; newFare: number; detourKm: number; freeMinutes: number; perMinute: number };

export function quoteStop(tripId: string, stop: { lat: number; lng: number; address?: string }) {
  return api.post<StopQuote>(`/rides/${tripId}/stop/quote`, stop);
}

export function requestStop(tripId: string, stop: { lat: number; lng: number; address?: string; expectedExtra: number }) {
  return api.post<StopQuote & { status: string }>(`/rides/${tripId}/stop`, stop);
}

export function cancelStopRequest(tripId: string) {
  return api.delete<{ ok: boolean }>(`/rides/${tripId}/stop`);
}
