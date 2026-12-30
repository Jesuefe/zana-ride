import { api } from './client';
import { errText as rentalErr, fmtStamp, rwf } from './rentals';

export { fmtStamp, rwf };
export const KGL = { address: 'Kigali International Airport (KGL)', lat: -1.96863, lng: 30.13945 };

export type AirportDriver = { id: string; name: string; photoUrl: string | null; rating: number; trips: number; car: string; bodyType: string | null; plate: string };
export type AirportBookingStatus = 'REQUESTED' | 'ACCEPTED' | 'PAID' | 'NO_DRIVER' | 'EXPIRED' | 'CANCELLED' | 'COMPLETED';
export type AirportBooking = {
  id: string; status: AirportBookingStatus; direction: 'TO_AIRPORT' | 'FROM_AIRPORT'; pickupAddress: string; dropoffAddress: string; startAt: string;
  passengers: number; bags: number; flightNo: string | null; price: number; payFee: number; paidAmount: number; payState: string | null;
  acceptedAt: string | null; payBy: string | null; paidAt: string | null; answerBy: string | null; cancelReason: string | null;
  driver: (AirportDriver & { phone: string | null }) | null;
};

export const airportDrivers = (startAt: string) => api.get<{ price: number; acceptMinutes: number; drivers: AirportDriver[] }>(`/airport/drivers?startAt=${encodeURIComponent(startAt)}`);
export const requestAirportRide = (b: {
  direction: string; pickupAddress: string; pickupLat?: number; pickupLng?: number; dropoffAddress: string; dropoffLat?: number; dropoffLng?: number;
  startAt: string; passengers: number; bags: number; flightNo?: string; driverId: string;
}) => api.post<AirportBooking>('/airport/bookings', b);
export const myAirportRides = () => api.get<AirportBooking[]>('/airport/bookings');
export const myAirportRide = (id: string) => api.get<AirportBooking>(`/airport/bookings/${id}`);
export const airportPayQuote = (id: string) => api.get<{ price: number; fee: number; total: number; wallet: { balance: number; charge: number; total: number; enough: boolean }; momoUnavailable?: boolean }>(`/airport/bookings/${id}/pay-quote`);
export const payAirportWithWallet = (id: string) => api.post<{ status: string }>(`/airport/bookings/${id}/pay-wallet`);
export const startAirportPayment = (id: string, body: { phone: string; pinId?: string; pin?: string }) => api.post<{ status: string; ref?: string; otpRequired?: boolean; pinId?: string }>(`/airport/bookings/${id}/pay`, body);
export const airportPayStatus = (id: string) => api.get<{ status: 'paid' | 'failed' | 'pending' | 'none' }>(`/airport/bookings/${id}/pay-status`);
export const cancelAirportRide = (id: string) => api.post<AirportBooking>(`/airport/bookings/${id}/cancel`);

/** Downloads the .ics file through the signed-in API and hands it to the phone's calendar. */
export async function addToCalendar(id: string) {
  const { ics } = await api.get<{ ics: string }>(`/airport/bookings/${id}/calendar`);
  const blob = new Blob([ics], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'zana-airport-ride.ics';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function errText(e: unknown, fallback = 'Something went wrong. Try again.') {
  const m = (e as { message?: string })?.message ?? '';
  const map: Record<string, string> = {
    TOO_SOON: 'Airport rides must be booked at least 2 hours ahead.',
    INVALID_TIME: 'Pick a date and time for your ride.',
    DRIVER_NOT_AVAILABLE: 'That driver just became unavailable. Please pick another.',
    ALREADY_BOOKED_AROUND_THAT_TIME: 'You already have an airport ride around that time.',
    ADDRESS_REQUIRED: 'Enter where we should pick you up or drop you off.',
    ALREADY_FINISHED: 'This ride is already finished.',
    NOT_CONFIRMED_YET: 'Your ride is not confirmed yet.',
  };
  return map[m] ?? rentalErr(e, fallback);
}
