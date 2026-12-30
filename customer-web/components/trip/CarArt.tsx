'use client';

import { useEffect, useState } from 'react';

// Picture of the driver's car. If the driver chose a model from the vehicle library we show that
// model in their colour; otherwise the generic ride-type picture (moto / economy / comfort).
const SRC: Record<string, { src: string; ratio: number }> = {
  BIKE: { src: '/cars/car-bike.webp', ratio: 0.91 },
  ECONOMY: { src: '/cars/car-economy.webp', ratio: 0.64 },
  COMFORT: { src: '/cars/car-comfort.webp', ratio: 0.51 },
};

type Entry = { make: string; model: string; imageUrl: string | null };
let catalogue: Entry[] | null = null;
let loading: Promise<void> | null = null;
function loadCatalogue(): Promise<void> {
  if (catalogue) return Promise.resolve();
  loading ??= fetch('https://zana.ajumalink.com/api/v1/vehicle-catalogue')
    .then(r => (r.ok ? r.json() : null))
    .then(j => { catalogue = Array.isArray(j?.vehicles) ? j.vehicles : []; })
    .catch(() => { loading = null; });
  return loading;
}

const TINT: Record<string, string> = {
  black: '#1c1c1e', silver: '#c4c7cc', grey: '#8a8d93', gray: '#8a8d93', blue: '#2f5fd0', red: '#d42b2b', green: '#2f9e5b', yellow: '#f2c230',
};

export type CarDriver = { vehicle?: string | null; vehicleMake?: string | null; vehicleModel?: string | null; vehicleColor?: string | null };

function find(driver?: CarDriver | null): Entry | null {
  if (!catalogue || !driver) return null;
  const text = (driver.vehicleMake && driver.vehicleModel ? `${driver.vehicleMake} ${driver.vehicleModel}` : driver.vehicle || '').trim().toLowerCase();
  if (!text) return null;
  return catalogue.find(v => v.imageUrl && `${v.make} ${v.model}`.toLowerCase() === text) ?? null;
}

export default function CarArt({ serviceType, width, className = '', driver }: { serviceType?: string | null; width: number; className?: string; driver?: CarDriver | null }) {
  const [, tick] = useState(0);
  useEffect(() => { if (driver && !catalogue) loadCatalogue().then(() => tick(n => n + 1)); }, [driver]);
  const hit = find(driver);
  if (hit?.imageUrl) {
    const tint = TINT[(driver?.vehicleColor || '').toLowerCase()];
    return (
      <span className={`relative inline-block select-none ${className}`} style={{ width, isolation: 'isolate' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={hit.imageUrl} alt="" width={width} loading="lazy" draggable={false} className="block h-auto w-full object-contain" />
        {tint && <span aria-hidden className="absolute inset-0" style={{ background: tint, mixBlendMode: 'multiply', WebkitMaskImage: `url(${hit.imageUrl})`, maskImage: `url(${hit.imageUrl})`, WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', WebkitMaskPosition: 'center', maskPosition: 'center' }} />}
      </span>
    );
  }
  const c = SRC[serviceType ?? ''] ?? SRC.ECONOMY;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={c.src} alt="" width={width} height={Math.round(width * c.ratio)} loading="lazy" draggable={false} className={`select-none object-contain ${className}`} />;
}
