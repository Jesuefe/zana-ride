// Simple line icons for the delivery vehicles, drawn in the current text colour.
type Props = { kind: 'BICYCLE' | 'MOTO' | 'CAR'; size?: number; className?: string };

export default function VehicleIcon({ kind, size = 28, className }: Props) {
  const common = { width: size, height: size, viewBox: '0 0 32 32', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className, 'aria-hidden': true };
  if (kind === 'BICYCLE') {
    return (
      <svg {...common}>
        <circle cx="7" cy="21" r="5" />
        <circle cx="25" cy="21" r="5" />
        <path d="M7 21 L13 11 H21 L25 21" />
        <path d="M13 11 L17 21 H7" />
        <path d="M21 11 L19.5 7 H23" />
        <path d="M11 11 L10 8 H13" />
      </svg>
    );
  }
  if (kind === 'MOTO') {
    return (
      <svg {...common}>
        <circle cx="6.5" cy="22" r="4.5" />
        <circle cx="25.5" cy="22" r="4.5" />
        <path d="M25.5 22 L21.5 11" />
        <path d="M19 10 H24" />
        <path d="M23.2 13.5 H26" />
        <path d="M6.5 22 L10.5 17.5 H18.5 L21.5 11" />
        <path d="M7.5 15 H14 L16.5 12.5 H19.5" />
        <path d="M12 22 H19.5" />
        <path d="M5 18 H8.5" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M3 21 V16.5 L6.5 15.5 L10 9.5 H21 L25 15.5 L29 16.5 V21 Z" />
      <path d="M9.5 15.5 H25" />
      <path d="M15.5 9.5 V15.5" />
      <circle cx="9.5" cy="21.5" r="3" fill="var(--zana-surface, #fff)" />
      <circle cx="22.5" cy="21.5" r="3" fill="var(--zana-surface, #fff)" />
    </svg>
  );
}
