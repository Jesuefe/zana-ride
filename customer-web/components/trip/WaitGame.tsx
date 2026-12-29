'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useLang } from '../../lib/LangContext';

// "Play while you wait": a small endless runner. Tap to switch lane and dodge the parcels.
// Pure canvas, no assets, so it costs nothing to load and runs on cheap phones.
const W = 320, H = 200, LANES = [62, 138], CAR = { w: 38, h: 22 };
const BEST_KEY = 'zana_wait_game_best';

function Game({ onScore }: { onScore: (n: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef({ lane: 1, obs: [] as { x: number; lane: number; kind: number }[], score: 0, speed: 2.2, t: 0, over: false, ticks: 0 });

  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    let raf = 0, last = performance.now();
    const s = state.current;

    const reset = () => { s.lane = 1; s.obs = []; s.score = 0; s.speed = 2.2; s.t = 0; s.over = false; s.ticks = 0; onScore(0); };
    const tap = () => { if (s.over) reset(); else s.lane = s.lane === 0 ? 1 : 0; };
    const key = (e: KeyboardEvent) => { if (e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); tap(); } };
    c.addEventListener('pointerdown', tap); window.addEventListener('keydown', key);

    const frame = (now: number) => {
      const dt = Math.min(2, (now - last) / 16.67); last = now;
      if (!s.over) {
        s.t += dt; s.ticks += dt;
        const spawnEvery = Math.max(38, 90 - s.score * 0.35);
        if (s.t >= spawnEvery) { s.t = 0; s.obs.push({ x: W + 20, lane: Math.random() < 0.5 ? 0 : 1, kind: Math.floor(Math.random() * 3) }); }
        for (const o of s.obs) o.x -= s.speed * dt * 2;
        s.obs = s.obs.filter(o => o.x > -30);
        s.speed = Math.min(5.2, 2.2 + s.score * 0.012);
        s.score = Math.floor(s.ticks / 6);
        onScore(s.score);
        const cy = LANES[s.lane];
        for (const o of s.obs) if (o.lane === s.lane && o.x < 60 + CAR.w / 2 && o.x > 60 - CAR.w / 2 - 12 && Math.abs(LANES[o.lane] - cy) < 8) { s.over = true; }
      }
      // draw
      ctx.fillStyle = '#7FC24B'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#3C3C3C'; ctx.fillRect(0, 34, W, 132);
      ctx.fillStyle = '#E7E7E7';
      const off = (s.ticks * s.speed * 2) % 40;
      for (let x = -off; x < W; x += 40) ctx.fillRect(x, 99, 22, 3);
      ctx.fillStyle = '#FFC244'; ctx.fillRect(0, 34, W, 3); ctx.fillRect(0, 163, W, 3);
      for (const o of s.obs) {
        const y = LANES[o.lane];
        ctx.fillStyle = ['#E8573D', '#2E86DE', '#F5B301'][o.kind];
        ctx.fillRect(o.x - 12, y - 12, 24, 24);
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(o.x - 12, y - 2, 24, 4); ctx.fillRect(o.x - 2, y - 12, 4, 24);
      }
      const y = LANES[s.lane];
      ctx.fillStyle = '#00A082'; ctx.beginPath(); ctx.roundRect(60 - CAR.w / 2, y - CAR.h / 2, CAR.w, CAR.h, 6); ctx.fill();
      ctx.fillStyle = '#B7F0E2'; ctx.fillRect(60 + 2, y - 8, 12, 16);
      ctx.fillStyle = '#111'; ctx.fillRect(60 - 14, y - 14, 9, 4); ctx.fillRect(60 + 6, y - 14, 9, 4); ctx.fillRect(60 - 14, y + 10, 9, 4); ctx.fillRect(60 + 6, y + 10, 9, 4);
      if (s.over) {
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 22px sans-serif'; ctx.fillText('Score ' + s.score, W / 2, 92);
        ctx.font = '14px sans-serif'; ctx.fillText('Tap to play again', W / 2, 120);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); c.removeEventListener('pointerdown', tap); window.removeEventListener('keydown', key); };
  }, [onScore]);

  return <canvas ref={ref} width={W} height={H} className="w-full touch-none select-none rounded-2xl" style={{ aspectRatio: `${W}/${H}` }} />;
}

export default function WaitGame() {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  useEffect(() => { try { setBest(Number(localStorage.getItem(BEST_KEY)) || 0); } catch { /* private mode */ } }, []);
  useEffect(() => {
    if (score > best) { setBest(score); try { localStorage.setItem(BEST_KEY, String(score)); } catch { /* ignore */ } }
  }, [score, best]);

  if (!open) {
    return (
      <div className="mt-3 overflow-hidden rounded-2xl bg-[#06251F] p-4 text-white">
        <p className="text-base font-black">{t('Play while you wait')}</p>
        <p className="mt-1 text-sm text-white/70">{t('Have some fun while you wait. Tap the screen to dodge the parcels.')}</p>
        <button type="button" onClick={() => setOpen(true)} className="mt-3 rounded-full bg-[#FFC244] px-5 py-2 text-sm font-black text-gray-900 active:scale-95">{t("Let's play")}</button>
      </div>
    );
  }
  return (
    <div className="mt-3 rounded-2xl bg-[#06251F] p-3 text-white">
      <div className="mb-2 flex items-center justify-between text-sm font-bold">
        <span>{t('Score')} {score}</span>
        <span className="text-white/60">{t('Best')} {best}</span>
        <button type="button" onClick={() => setOpen(false)} aria-label={t('Close')} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10"><X size={14} /></button>
      </div>
      <Game onScore={setScore} />
    </div>
  );
}
