// Picture of the ride type (moto / economy / comfort), shown next to the driver's photo.
const SRC: Record<string, { src: string; ratio: number }> = {
  BIKE: { src: '/cars/car-bike.webp', ratio: 0.91 },
  ECONOMY: { src: '/cars/car-economy.webp', ratio: 0.64 },
  COMFORT: { src: '/cars/car-comfort.webp', ratio: 0.51 },
};

export default function CarArt({ serviceType, width, className = '' }: { serviceType?: string | null; width: number; className?: string }) {
  const c = SRC[serviceType ?? ''] ?? SRC.ECONOMY;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={c.src} alt="" width={width} height={Math.round(width * c.ratio)} loading="lazy" draggable={false} className={`select-none object-contain ${className}`} />;
}
