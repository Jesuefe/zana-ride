'use client';

import { useEffect, useRef } from 'react';

export default function AlarmSound({ active }: { active: boolean }) {
  const ctx = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (!active) return;
    const beep = () => {
      try {
        if (!ctx.current) ctx.current = new AudioContext();
        const c = ctx.current; const osc = c.createOscillator(); const gain = c.createGain();
        osc.connect(gain); gain.connect(c.destination); osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.3, c.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.4);
        osc.start(); osc.stop(c.currentTime + 0.4);
      } catch { /* audio may be blocked until the user interacts */ }
    };
    beep();
    const id = setInterval(beep, 1200);
    return () => clearInterval(id);
  }, [active]);
  return null;
}
