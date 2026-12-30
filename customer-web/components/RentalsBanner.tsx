'use client';

import Link from 'next/link';

/** Home-screen entry to car rentals: Kigali skyline, a car that drives in, and a "Browse cars" button. */
export default function RentalsBanner() {
  return (
    <Link href="/rentals" aria-label="Rent a car in Kigali. Browse cars." className="zana-rent-banner">
      {/* The animated scene lives in its own clipped box so iOS Safari cannot paint it over the text. */}
      <span className="zana-rent-scene" aria-hidden="true">
        <span className="zana-rent-bg" />
        <span className="zana-rent-road" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="zana-rent-car" src="/rental-car.webp" alt="" />
        <span className="zana-rent-shade" />
      </span>
      <span className="zana-rent-text">
        <small>RENTALS</small>
        <strong>Rent a car in Kigali</strong>
        <em>Self-drive or with a driver</em>
        <b>Browse cars</b>
      </span>
    </Link>
  );
}
