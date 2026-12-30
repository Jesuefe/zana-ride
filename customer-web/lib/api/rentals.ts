import { api } from './client';

export type RentalBookingStatus = 'REQUESTED' | 'ACCEPTED' | 'DEPOSIT_PAID' | 'ACTIVE' | 'COMPLETED' | 'DISPUTED' | 'DECLINED' | 'EXPIRED' | 'CANCELLED';

export type RentalCar = {
  id: string; make: string; model: string; bodyType: string; color: string; plate: string; seats: number; gearbox: string; fuel: string;
  pricePerDay: number; driverPerDay: number | null; selfDrive: boolean; pickupArea: string | null; imageUrl: string | null; photoUrls: string[];
  shop?: { id: string; name: string };
  quote?: Quote; quoteWithDriver?: Quote | null; depositPct?: number; shopAddress?: string | null;
};
export type Quote = { days: number; driverPerDay: number; rentalPrice: number; depositAmount: number; commissionAmount: number };

export type RentalBooking = {
  id: string; status: RentalBookingStatus; startAt: string; endAt: string; days: number; withDriver: boolean;
  pricePerDay: number; driverPerDay: number; rentalPrice: number; depositPct: number; depositAmount: number; depositRefunded: number; depositToShop: number;
  answerBy: string; payBy: string | null; fuelLevel: string | null; damageNote: string | null; resolutionNote: string | null; declineReason: string | null; createdAt: string;
  car?: RentalCar; shop?: { id: string; name: string; address: string | null };
  refund?: number;
  totalDue?: number; payFee?: number; payState?: string | null; paidAmount?: number; payPhoneHint?: string | null;
};

export const browseRentalCars = (q: { from?: string; to?: string; bodyType?: string }) => {
  const p = new URLSearchParams();
  if (q.from) p.set('from', q.from);
  if (q.to) p.set('to', q.to);
  if (q.bodyType) p.set('bodyType', q.bodyType);
  return api.get<RentalCar[]>(`/rentals/cars${p.toString() ? `?${p}` : ''}`);
};
export const rentalCarDetail = (id: string, from?: string, to?: string) =>
  api.get<RentalCar>(`/rentals/cars/${id}${from && to ? `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : ''}`);
export const requestRental = (b: { carId: string; startAt: string; endAt: string; withDriver: boolean; note?: string }) => api.post<RentalBooking>('/rentals/bookings', b);
export const myRentals = () => api.get<RentalBooking[]>('/rentals/bookings');
export const myRental = (id: string) => api.get<RentalBooking>(`/rentals/bookings/${id}`);
export type RentalPayStart = { status: string; ref?: string; otpRequired?: boolean; pinId?: string };
export const startRentalPayment = (id: string, body: { phone: string; pinId?: string; pin?: string }) => api.post<RentalPayStart>(`/rentals/bookings/${id}/pay`, body);
export const rentalPayQuote = (id: string) => api.get<{ rentalPrice: number; depositAmount: number; fee: number; total: number; wallet: { balance: number; charge: number; total: number; enough: boolean }; momoUnavailable?: boolean }>(`/rentals/bookings/${id}/pay-quote`);
export const payRentalWithWallet = (id: string) => api.post<{ status: string }>(`/rentals/bookings/${id}/pay-wallet`);
export const rentalPayStatus = (id: string) => api.get<{ status: 'paid' | 'failed' | 'pending' | 'none' }>(`/rentals/bookings/${id}/pay-status`);
export const savedMomoNumbers = () => api.get<{ id: string; phone: string }[]>('/wallet/saved-numbers');
export const cancelRentalBooking = (id: string) => api.post<RentalBooking>(`/rentals/bookings/${id}/cancel`);

export const BODY_TYPES = [
  { id: '', label: 'All' }, { id: 'hatchback', label: 'Hatchback' }, { id: 'sedan', label: 'Sedan' }, { id: 'suv', label: 'SUV' }, { id: 'van', label: 'Van' },
];

export const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
const D = (s: string) => new Date(s);
export const fmtDay = (s: string) => D(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtTime = (s: string) => D(s).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const fmtStamp = (s: string) => `${fmtDay(s)}, ${fmtTime(s)}`;
export const carName = (c?: { make: string; model: string }) => (c ? `${c.make} ${c.model}` : 'Car');

export function timeLeft(iso: string, now = Date.now()) {
  const ms = D(iso).getTime() - now;
  if (ms <= 0) return 'time is up';
  const m = Math.ceil(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** Local "YYYY-MM-DDTHH:mm" for a datetime-local box. */
export function toLocalInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function defaultRange() {
  const s = new Date(); s.setDate(s.getDate() + 1); s.setHours(9, 0, 0, 0);
  const e = new Date(s); e.setDate(e.getDate() + 3);
  return { start: toLocalInput(s), end: toLocalInput(e) };
}

export function errText(e: unknown, fallback = 'Something went wrong. Try again.') {
  const m = (e as { message?: string })?.message ?? '';
  const map: Record<string, string> = {
    DATES_NOT_AVAILABLE: 'Sorry, this car was just taken for those dates.',
    INVALID_DATES: 'Check your dates. Pick-up must be in the future and the return after it, within 30 days.',
    TOO_MANY_OPEN_REQUESTS: 'You already have 3 requests waiting for an answer. Wait for a reply first.',
    CAR_NOT_AVAILABLE: 'This car is not available right now.',
    CAR_NOT_FOUND: 'This car is not available any more.',
    DRIVER_NOT_OFFERED: 'This shop does not offer a driver for this car.',
    DRIVER_REQUIRED: 'This car is only rented with a driver.',
    CANNOT_RENT_YOUR_OWN_CAR: 'You cannot rent your own car.',
    PAYMENT_TIME_PASSED: 'The time to pay has passed. Send a new request.',
    BOOKING_NOT_WAITING_FOR_PAYMENT: 'This booking is not waiting for a payment.',
    INSUFFICIENT_WALLET_BALANCE: 'Your wallet does not have enough. Top it up or pay with mobile money.',
    WALLET_NOT_FOUND: 'You do not have a wallet yet. Pay with mobile money.',
    PAYMENT_ALREADY_PENDING: 'A mobile money payment is still waiting. Approve it on your phone first.',
    BOOKING_CHANGED: 'This booking just changed. Reload and try again.',
    INVALID_MOBILE_MONEY_NUMBER: 'Enter a valid mobile money number.',
    CANNOT_CANCEL_NOW: 'This rental can no longer be cancelled here.',
  };
  return map[m] ?? (m && m === m.toUpperCase() && !m.includes(' ') ? fallback : m || fallback);
}
