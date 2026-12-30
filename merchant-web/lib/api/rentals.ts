import { api } from './client';

export type RentalBookingStatus = 'REQUESTED' | 'ACCEPTED' | 'DEPOSIT_PAID' | 'ACTIVE' | 'COMPLETED' | 'DISPUTED' | 'DECLINED' | 'EXPIRED' | 'CANCELLED';

export type RentalCar = {
  id: string; make: string; model: string; bodyType: string; color: string; plate: string; seats: number; gearbox: string; fuel: string;
  pricePerDay: number; driverPerDay: number | null; selfDrive: boolean; pickupArea: string | null; imageUrl: string | null; photoUrls: string[];
  status: 'ACTIVE' | 'PAUSED' | 'GARAGE'; approval: 'PENDING' | 'APPROVED' | 'REJECTED'; rejectReason?: string | null; hasPapers?: boolean;
};

export type RentalBooking = {
  id: string; status: RentalBookingStatus; startAt: string; endAt: string; days: number; withDriver: boolean;
  pricePerDay: number; driverPerDay: number; rentalPrice: number; depositPct: number; depositAmount: number; depositRefunded: number; depositToShop: number;
  answerBy: string; payBy: string | null; pickedUpAt: string | null; returnedAt: string | null; completedAt: string | null;
  fuelLevel: string | null; kmAtReturn: number | null; damageNote: string | null; resolutionNote: string | null; declineReason: string | null; customerNote: string | null;
  commissionAmount: number; commissionCollected: number; createdAt: string;
  car?: RentalCar; customer?: { id: string; name: string; phone: string };
};

export type RentalSummary = {
  shop: { id: string; name: string; status: string };
  carsOut: number; pickupsToday: number; cars: number; newRequests: number; requests: RentalBooking[]; earnedThisMonth: number;
  rules: { depositPct: number; commissionPct: number; answerMinutes: number };
};

export type RentalCalendar = {
  car: RentalCar; month: string;
  bookings: { id: string; status: RentalBookingStatus; startAt: string; endAt: string }[];
  blocks: { id: string; startAt: string; endAt: string; note: string | null }[];
};

export type CatalogueVehicle = { id: string; make: string; model: string; bodyType: string; imageUrl: string };
export type Catalogue = { version: number; bodyTypes: { id: string; label: string }[]; vehicles: CatalogueVehicle[] };

export const rentalSummary = () => api.get<RentalSummary>('/merchant/rentals/summary');
export const rentalCars = () => api.get<RentalCar[]>('/merchant/rentals/cars');
export const addRentalCar = (b: Record<string, unknown>) => api.post<RentalCar>('/merchant/rentals/cars', b);
export const updateRentalCar = (id: string, b: Record<string, unknown>) => api.patch<RentalCar>(`/merchant/rentals/cars/${id}`, b);
export const uploadRentalPapers = (id: string, fileBase64: string) => api.post(`/merchant/rentals/cars/${id}/papers`, { fileBase64 });
export const uploadRentalPhoto = (id: string, imageBase64: string) => api.post<RentalCar>(`/merchant/rentals/cars/${id}/photos`, { imageBase64 });
export const rentalCalendar = (id: string, month: string) => api.get<RentalCalendar>(`/merchant/rentals/cars/${id}/calendar?month=${month}`);
export const blockRentalDates = (id: string, startAt: string, endAt: string, note?: string) => api.post(`/merchant/rentals/cars/${id}/blocks`, { startAt, endAt, note });
export const unblockRentalDates = (id: string, blockId: string) => api.delete(`/merchant/rentals/cars/${id}/blocks/${blockId}`);
export const rentalBookings = (status?: string) => api.get<RentalBooking[]>(`/merchant/rentals/bookings${status ? `?status=${status}` : ''}`);
export const rentalBooking = (id: string) => api.get<RentalBooking>(`/merchant/rentals/bookings/${id}`);
export const acceptRental = (id: string) => api.post<RentalBooking>(`/merchant/rentals/bookings/${id}/accept`);
export const declineRental = (id: string, reason?: string) => api.post<RentalBooking>(`/merchant/rentals/bookings/${id}/decline`, { reason });
export const handoverRental = (id: string) => api.post<RentalBooking>(`/merchant/rentals/bookings/${id}/handover`);
export const cancelRental = (id: string) => api.post<RentalBooking>(`/merchant/rentals/bookings/${id}/cancel`);
export const returnRental = (id: string, b: { fuelLevel?: string; km?: number; damageNote?: string }) => api.post<RentalBooking>(`/merchant/rentals/bookings/${id}/return`, b);
export const fetchCatalogue = () => api.get<Catalogue>('/vehicle-catalogue');
export const fetchMerchantType = () => api.get<{ merchantType?: string }>('/merchant/me');

// ── small display helpers ────────────────────────────────────────────────
export const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
const D = (s: string) => new Date(s);
export const fmtDay = (s: string) => D(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtTime = (s: string) => D(s).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const fmtRange = (a: string, b: string) => `${fmtDay(a)} ${fmtTime(a)} to ${fmtDay(b)} ${fmtTime(b)}`;
export const fmtShortRange = (a: string, b: string) => `${fmtDay(a)} to ${fmtDay(b)}`;
export const carName = (c?: { make: string; model: string }) => (c ? `${c.make} ${c.model}` : 'Car');

/** "1 h 40 min" until a moment, or "time is up". */
export function timeLeft(iso: string, now = Date.now()) {
  const ms = D(iso).getTime() - now;
  if (ms <= 0) return 'time is up';
  const m = Math.ceil(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

export const STATUS_LABEL: Record<RentalBookingStatus, string> = {
  REQUESTED: 'Waiting for you', ACCEPTED: 'Waiting for payment', DEPOSIT_PAID: 'Ready for pick-up', ACTIVE: 'Car is out',
  COMPLETED: 'Done', DISPUTED: 'Zana is reviewing', DECLINED: 'Declined', EXPIRED: 'Expired', CANCELLED: 'Cancelled',
};
export const STATUS_STYLE: Record<RentalBookingStatus, string> = {
  REQUESTED: 'bg-amber-100 text-amber-700', ACCEPTED: 'bg-blue-100 text-blue-700', DEPOSIT_PAID: 'bg-emerald-100 text-emerald-700', ACTIVE: 'bg-teal-100 text-teal-700',
  COMPLETED: 'bg-gray-100 text-gray-600', DISPUTED: 'bg-red-100 text-red-700', DECLINED: 'bg-gray-100 text-gray-500', EXPIRED: 'bg-gray-100 text-gray-500', CANCELLED: 'bg-gray-100 text-gray-500',
};

export function errText(e: unknown, fallback = 'Something went wrong. Try again.') {
  const m = (e as { message?: string })?.message ?? '';
  const map: Record<string, string> = {
    DATES_NOT_AVAILABLE: 'Those dates are already taken for this car.',
    ANSWER_TIME_PASSED: 'The time to answer has passed.',
    BOOKING_NOT_WAITING_FOR_ANSWER: 'This request was already answered.',
    PLATE_ALREADY_ADDED: 'You already added a car with this plate.',
    INVALID_PRICE: 'Enter a price per day between 5,000 and 2,000,000 RWF.',
    MAKE_MODEL_AND_PLATE_REQUIRED: 'Car make, model and plate are needed.',
    A_BOOKING_ALREADY_COVERS_THESE_DATES: 'A booking already covers some of these dates.',
    INVALID_DATES: 'Check the dates.',
    CAR_IS_NOT_OUT: 'This car is not out on a rental.',
    OFFER_SELF_DRIVE_OR_A_DRIVER: 'Offer self-drive, a driver, or both.',
    NOT_A_RENTAL_MERCHANT: 'This account is not a car rental shop.',
  };
  return map[m] ?? (m && m === m.toUpperCase() && !m.includes(' ') ? fallback : m || fallback);
}
