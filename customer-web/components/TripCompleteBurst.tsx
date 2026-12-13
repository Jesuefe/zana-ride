'use client';

import { useEffect, useState } from 'react';

// Brief "trip done" celebration: a green disc, a drawn check and a few dots.
// Shows once per mount, disappears on its own, never blocks the rating sheet
// (it is pointer-events:none and gone after ~2.6 s).
const DOTS = [
  ['-90px', '-80px', '#00A082'], ['90px', '-70px', '#FFC244'], ['-100px', '40px', '#FFC244'],
  ['100px', '55px', '#00A082'], ['-40px', '-110px', '#FFC244'], ['45px', '-115px', '#00A082'],
];

export default function TripCompleteBurst({ title, show }: { title: string; show: boolean }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!show) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 2700);
    return () => clearTimeout(t);
  }, [show]);
  if (!visible) return null;
  return (
    <div className="zm-complete" style={{ pointerEvents: 'none' }} role="status" aria-live="polite">
      <div style={{ position: 'relative' }}>
        <div className="zm-complete-ring">
          <svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true">
            <path className="zm-complete-check" d="M14 29l9 9 19-21" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {DOTS.map(([x, y, c], i) => (
          <span key={i} className="zm-dot" style={{ background: c, ['--zm-x' as any]: x, ['--zm-y' as any]: y }} />
        ))}
      </div>
      <p className="zm-complete-title">{title}</p>
    </div>
  );
}
