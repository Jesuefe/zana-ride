'use client';

import { useEffect, useState } from 'react';
import { api } from './api/client';

export type AirportOffer = {
  offerId: string; bookingId: string; expiresAt: string; direction: 'TO_AIRPORT' | 'FROM_AIRPORT'; startAt: string;
  pickupAddress: string; dropoffAddress: string; passengers: number; bags: number; earn: number;
};
export type AirportAppointment = {
  bookingId: string; status: 'ACCEPTED' | 'PAID'; direction: 'TO_AIRPORT' | 'FROM_AIRPORT'; startAt: string; pickupAddress: string; dropoffAddress: string;
  passengers: number; bags: number; flightNo: string | null; earn: number; stillOnAt: string | null; rider: { name: string; phone: string | null };
};
export type AirportHome = { open: boolean; offers: AirportOffer[]; appointments: AirportAppointment[] };

const KEY = 'zana_airport_driver';

/** True when Zana staff switched this driver on for airport rides. Remembered so the tabs do not jump on every open. */
export function useAirportDriver() {
  const [airport, setAirport] = useState<boolean>(() => {
    try { return typeof window !== 'undefined' && window.localStorage.getItem(KEY) === '1'; } catch { return false; }
  });
  useEffect(() => {
    let off = false;
    api.get<{ isAirportDriver?: boolean }>('/driver/me').then(p => {
      if (off) return;
      const on = !!p?.isAirportDriver;
      setAirport(on);
      try { window.localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ }
    }).catch(() => {});
    return () => { off = true; };
  }, []);
  return airport;
}

export const getAirportHome = () => api.get<AirportHome>('/driver/airport');
export const setAirportOpen = (open: boolean) => api.post<{ open: boolean }>('/driver/airport/open', { open });
export const acceptAirportOffer = (id: string) => api.post<AirportHome>(`/driver/airport/offers/${id}/accept`);
export const declineAirportOffer = (id: string) => api.post<AirportHome>(`/driver/airport/offers/${id}/decline`);
export const cancelAirportRide = (id: string) => api.post<AirportHome>(`/driver/airport/bookings/${id}/cancel`);
export const confirmStillOn = (id: string) => api.post<AirportHome>(`/driver/airport/bookings/${id}/still-on`);
export const completeAirportRide = (id: string) => api.post<AirportHome>(`/driver/airport/bookings/${id}/complete`);
