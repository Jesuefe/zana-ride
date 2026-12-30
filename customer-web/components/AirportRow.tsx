'use client';

import Link from 'next/link';
import { ChevronRight, Plane } from 'lucide-react';
import ActiveBookings from './ActiveBookings';

/** Animated "Airport ride" row shown under the destination card on the home screen. */
export default function AirportRow() {
  return (
    <>
    <div className="zana-home-active"><ActiveBookings /></div>
    <Link href="/airport" className="zana-airport-row" aria-label="Book an airport ride">
      <span className="zana-airport-icon"><span className="zana-airport-ring" aria-hidden /><Plane size={20} /></span>
      <span className="zana-airport-text">
        <b>Airport ride</b>
        <small>Pick a driver and a time, ahead of your flight</small>
        <span className="zana-airport-track" aria-hidden><i /><Plane size={12} className="zana-airport-fly" /></span>
      </span>
      <ChevronRight size={20} className="zana-airport-chev" />
    </Link>
    </>
  );
}
