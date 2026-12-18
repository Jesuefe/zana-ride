'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Check } from 'lucide-react';

/** Short vibration, where the phone supports it. Never throws. */
export function haptic(pattern: number | number[]) {
  try { if (typeof navigator !== 'undefined') navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

/**
 * A big green tick with a message ("Trip ended"), shown at the top of the
 * screen for a moment. It lives outside React so it still shows when the
 * screen changes straight after the slide.
 */
export function showTick(message: string) {
  if (typeof document === 'undefined') return;
  document.getElementById('zana-tick-toast')?.remove();
  const el = document.createElement('div');
  el.id = 'zana-tick-toast';
  el.setAttribute('role', 'status');
  el.style.cssText = 'position:fixed;left:50%;top:max(16px,env(safe-area-inset-top));transform:translate(-50%,-24px);z-index:2147483000;display:flex;align-items:center;gap:10px;background:#0f172a;color:#fff;padding:10px 18px 10px 10px;border-radius:999px;box-shadow:0 10px 30px rgba(0,0,0,.35);font:800 14px system-ui,sans-serif;opacity:0;transition:transform .28s cubic-bezier(.2,.8,.2,1),opacity .28s;pointer-events:none;max-width:90vw';
  el.innerHTML = '<span style="width:30px;height:30px;border-radius:50%;background:#00A082;display:flex;align-items:center;justify-content:center;flex:none"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><span></span>';
  (el.lastChild as HTMLElement).textContent = message;
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'translate(-50%,0)'; });
  setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translate(-50%,-24px)'; setTimeout(() => el.remove(), 320); }, 2200);
}

/**
 * Slide-to-confirm control. The person must drag the thumb to the end; a tap does nothing.
 * - light buzz when the thumb is grabbed, a tick-buzz when it passes the point of no return
 * - success buzz + a tick message when the action goes through, an error buzz when it fails
 * - onComplete may return false to say "nothing happened yet" (for example a PIN is still needed):
 *   the slider then springs back with no tick.
 */
export default function SlideToConfirm({
  label,
  successLabel,
  onComplete,
  color = '#00A082',
  disabled = false,
  busyLabel = '…',
}: {
  label: string;
  successLabel: string;
  onComplete: () => Promise<void | boolean> | void | boolean;
  color?: string;
  disabled?: boolean;
  busyLabel?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const pointerId = useRef<number | null>(null);
  const startX = useRef(0);
  const offsetRef = useRef(0);
  const passed = useRef(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const THUMB = 52;
  const EDGE = 6;
  const getMax = () => Math.max(0, (trackRef.current?.clientWidth ?? 320) - THUMB - EDGE * 2);
  const move = (v: number) => { offsetRef.current = v; setOffset(v); };

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || busy || done) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerId.current = e.pointerId;
    startX.current = e.clientX - offsetRef.current;
    passed.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
    haptic(8);
  };

  const moveEv = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || pointerId.current !== e.pointerId) return;
    const max = getMax();
    const next = Math.max(0, Math.min(max, e.clientX - startX.current));
    move(next);
    const reached = next >= Math.max(48, max * 0.82);
    if (reached && !passed.current) { passed.current = true; haptic(25); }
    if (!reached && passed.current) passed.current = false;
  };

  const run = async () => {
    setBusy(true);
    try {
      const result = await onComplete();
      if (result === false) { haptic(12); if (mounted.current) { setBusy(false); move(0); } return; }
      haptic([35, 45, 90]);
      showTick(successLabel);
      if (mounted.current) setDone(true);
      setTimeout(() => { if (mounted.current) { setDone(false); setBusy(false); move(0); } }, 1100);
    } catch {
      haptic([120, 60, 120]);
      if (mounted.current) { setBusy(false); move(0); }
    }
  };

  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || pointerId.current !== e.pointerId) return;
    const max = getMax();
    setDragging(false);
    pointerId.current = null;
    if (offsetRef.current >= Math.max(48, max * 0.82)) { move(max); void run(); }
    else move(0);
  };

  const cancel = () => {
    if (!busy && !done) { setDragging(false); pointerId.current = null; move(0); }
  };

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Keyboard / screen-reader users cannot swipe: Enter or Space confirms.
    if ((e.key === 'Enter' || e.key === ' ') && !disabled && !busy && !done) { e.preventDefault(); move(getMax()); void run(); }
  };

  return (
    <div
      ref={trackRef}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || busy || done}
      aria-label={done ? successLabel : busy ? busyLabel : label}
      className="relative h-[60px] rounded-full select-none touch-none overflow-hidden border-2 shadow-sm"
      style={{ borderColor: disabled ? '#E5E7EB' : color, background: disabled ? '#F3F4F6' : '#FFFFFF', opacity: disabled ? 0.65 : 1 }}
      onPointerDown={down}
      onPointerMove={moveEv}
      onPointerUp={up}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={onKey}
    >
      <div
        className="absolute inset-0 flex items-center justify-center pointer-events-none transition-colors"
        style={{ color: done ? '#fff' : disabled ? '#9CA3AF' : color, background: done ? color : 'transparent' }}
      >
        <span className="text-[13px] font-extrabold tracking-wide" style={{ paddingLeft: done ? 0 : THUMB * 0.6, opacity: dragging && offset > 40 ? 0.35 : 1 }}>
          {done ? successLabel : busy ? busyLabel : label}
        </span>
      </div>

      {!busy && !done && (
        <div
          className="absolute left-[6px] top-[6px] bottom-[6px] rounded-full pointer-events-none"
          style={{ width: offset + THUMB, background: `${color}22`, transition: dragging ? 'none' : 'width 180ms ease-out' }}
        />
      )}

      <div
        className="absolute top-[4px] left-[4px] w-[52px] h-[52px] rounded-full z-10 flex items-center justify-center shadow-lg border-2 border-white"
        style={{
          transform: `translateX(${offset}px) scale(${done ? 0 : 1})`,
          background: disabled ? '#9CA3AF' : color,
          transition: dragging ? 'none' : 'transform 180ms cubic-bezier(.2,.8,.2,1)',
        }}
      >
        {busy ? (
          <span className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
        ) : (
          <ChevronRight size={24} color="white" strokeWidth={3} />
        )}
      </div>
      {done && <Check size={30} color="#fff" strokeWidth={3.5} className="absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />}
    </div>
  );
}
