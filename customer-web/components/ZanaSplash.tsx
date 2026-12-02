'use client';

import { useEffect, useState } from 'react';

type ZanaSplashProps = {
  onDone?: () => void;
  variant?: 'customer' | 'driver';
};

// Where each lit window / star sits (x, y in the 400×200 hills scene and in % for stars).
const WINDOWS: [number, number, number][] = [
  [34, 176, 0], [58, 181, 1], [96, 174, 2], [128, 180, 0], [160, 172, 3], [214, 178, 1],
  [246, 171, 2], [272, 180, 0], [305, 176, 3], [338, 182, 1], [366, 175, 2], [188, 184, 3],
];
const STARS: [number, number, number][] = [
  [8, 9, 0], [19, 22, 2], [31, 6, 1], [44, 17, 3], [58, 8, 0], [71, 20, 2], [83, 7, 1],
  [93, 18, 3], [14, 34, 1], [37, 30, 0], [66, 33, 3], [88, 31, 2], [52, 26, 1],
];

/**
 * ZANA's brand intro, shot like a title sequence: letterbox bars, a dusk Kigali
 * skyline, a headlight that rides the yellow route to its destination, a lens
 * flare on arrival, then the title and promise. Pure CSS/SVG, no assets or network.
 * About 3.4 s, shown once per session; the app loads underneath the whole time.
 */
export default function ZanaSplash({ onDone, variant = 'customer' }: ZanaSplashProps) {
  const [leaving, setLeaving] = useState(false);
  const isDriver = variant === 'driver';

  useEffect(() => {
    let reduced = false;
    try {
      reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      // keep the full animation when matchMedia is unavailable
    }
    if (reduced) {
      const done = setTimeout(() => onDone?.(), 450);
      return () => clearTimeout(done);
    }
    const out = setTimeout(() => setLeaving(true), 3000);
    const done = setTimeout(() => onDone?.(), 3480);
    return () => { clearTimeout(out); clearTimeout(done); };
  }, [onDone]);

  return (
    <div className={`zs ${leaving ? 'zs-leaving' : ''}`} role="status" aria-label="ZANA loading">
      {/* Night sky, stars and the warm glow behind the hills */}
      <div className="zs-sky" aria-hidden="true" />
      <div className="zs-stars" aria-hidden="true">
        {STARS.map(([x, y, d], i) => (
          <span key={i} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${d * 0.5 + i * 0.07}s` }} />
        ))}
      </div>
      <div className="zs-horizon" aria-hidden="true" />

      {/* Three layers of hills drifting at different speeds */}
      <svg className="zs-hills" viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="zsBack" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#12413a" /><stop offset="1" stopColor="#071a16" /></linearGradient>
        </defs>
        <g className="zs-hill zs-hill-back"><path d="M-20 150 C20 120 70 110 110 128 C150 146 180 100 230 96 C280 92 310 130 360 118 C385 112 405 120 420 124 V210 H-20Z" fill="url(#zsBack)" /></g>
        <g className="zs-hill zs-hill-mid"><path d="M-20 170 C30 150 90 158 130 146 C175 133 205 150 250 142 C300 134 340 156 420 146 V210 H-20Z" fill="#06201b" /></g>
        <g className="zs-hill zs-hill-front">
          <path d="M-20 190 C40 176 110 186 170 179 C240 171 300 187 420 177 V210 H-20Z" fill="#030f0c" />
          {WINDOWS.map(([x, y, d], i) => <circle key={i} className="zs-window" cx={x} cy={y} r="1.1" style={{ animationDelay: `${1.2 + d * 0.35}s` }} />)}
        </g>
      </svg>

      {/* The journey */}
      <div className="zs-core">
        <div className="zs-route">
          <svg viewBox="0 0 280 142" role="presentation" overflow="visible">
            <path className="zs-route-glow" pathLength="100" strokeDashoffset="100" d="M35 32 H174 L92 108 H239"><animate attributeName="stroke-dashoffset" from="100" to="0" dur="1.4s" begin="0.38s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.55 0.05 0.35 1" /></path>
            <path className="zs-route-line" pathLength="100" strokeDashoffset="100" d="M35 32 H174 L92 108 H239"><animate attributeName="stroke-dashoffset" from="100" to="0" dur="1.4s" begin="0.38s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.55 0.05 0.35 1" /></path>
            <path className="zs-route-dash" d="M35 32 H174 L92 108 H239" mask="url(#zsMask)" />
            <defs>
              <filter id="zsBlurA" x="-300%" y="-300%" width="700%" height="700%"><feGaussianBlur stdDeviation="9" /></filter>
              <filter id="zsBlurB" x="-300%" y="-300%" width="700%" height="700%"><feGaussianBlur stdDeviation="3.2" /></filter>
              <path id="zsPath" d="M35 32 H174 L92 108 H239" />
              <mask id="zsMask" maskUnits="userSpaceOnUse" x="-20" y="-20" width="320" height="180"><path className="zs-mask-line" pathLength="100" strokeDashoffset="100" d="M35 32 H174 L92 108 H239"><animate attributeName="stroke-dashoffset" from="100" to="0" dur="1.4s" begin="0.38s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.55 0.05 0.35 1" /></path></mask>
            </defs>
            <circle className="zs-origin" cx="35" cy="32" r="6" />
            <g opacity="0">
              <circle r="15" fill="#ffaa28" opacity=".55" filter="url(#zsBlurA)" />
              <circle r="6.5" fill="#ffe7a0" filter="url(#zsBlurB)" />
              <circle r="2.6" fill="#fff" />
              <animateMotion dur="1.4s" begin="0.38s" fill="freeze" calcMode="spline" keyTimes="0;1" keyPoints="0;1" keySplines="0.55 0.05 0.35 1"><mpath href="#zsPath" /></animateMotion>
              <animate attributeName="opacity" dur="1.9s" begin="0.38s" fill="freeze" values="0;1;1;0" keyTimes="0;0.04;0.78;1" />
            </g>
            <circle className="zs-ring zs-ring-a" cx="239" cy="108" r="9" />
            <circle className="zs-ring zs-ring-b" cx="239" cy="108" r="9" />
            <circle className="zs-dest" cx="239" cy="108" r="8" />
            <circle className="zs-dest-core" cx="239" cy="108" r="3" />
          </svg>
          <span className="zs-flare" />
        </div>

        <div className="zs-title" aria-label="ZANA">
          {'ZANA'.split('').map((l, i) => (
            <span key={i} className={i === 1 ? 'zs-accent' : ''} style={{ animationDelay: `${1.95 + i * 0.09}s` }}>{l}</span>
          ))}
          <i className="zs-sheen" />
        </div>

        <div className="zs-tagline">
          <b /><span>{isDriver ? 'RIDE. DELIVER. EARN.' : 'MOVE KIGALI'}</span><b />
        </div>
      </div>

      <div className="zs-footer" aria-hidden="true">RIDES · DELIVERIES · SHOPPING</div>

      {/* Film look: grain, vignette, letterbox */}
      <div className="zs-grain" aria-hidden="true" />
      <div className="zs-vignette" aria-hidden="true" />
      <div className="zs-bar zs-bar-top" aria-hidden="true" />
      <div className="zs-bar zs-bar-bottom" aria-hidden="true" />

      <style jsx>{`
        .zs {
          --green: #00a082; --yellow: #ffc244;
          position: fixed; inset: 0; z-index: 99999; overflow: hidden; isolation: isolate;
          display: grid; place-items: center; background: #030b09; color: #fff;
          opacity: 1; transition: opacity 460ms cubic-bezier(.4,0,.2,1), visibility 460ms;
        }
        .zs-leaving { opacity: 0; visibility: hidden; pointer-events: none; }
        .zs-leaving .zs-core { animation: zsPush 480ms cubic-bezier(.5,0,.75,0) both; }
        .zs-leaving .zs-bar-top { transform: translateY(-100%); }
        .zs-leaving .zs-bar-bottom { transform: translateY(100%); }

        .zs-sky { position: absolute; inset: 0; z-index: -6; background: radial-gradient(120% 70% at 50% 100%, #0f3b33 0%, #07201b 38%, #030b09 78%); animation: zsFade 900ms ease-out both; }
        .zs-stars span { position: absolute; width: 2px; height: 2px; border-radius: 50%; background: #dff7ef; opacity: 0; animation: zsTwinkle 2.8s ease-in-out infinite; z-index: -5; }
        .zs-horizon { position: absolute; left: 50%; bottom: 8%; width: 140%; height: 38%; transform: translateX(-50%); z-index: -5;
          background: radial-gradient(ellipse at center bottom, rgba(255,194,68,.34) 0%, rgba(255,150,40,.12) 38%, transparent 70%); opacity: 0; animation: zsHorizon 1600ms 150ms ease-out both; }

        .zs-hills { position: absolute; left: 0; bottom: 0; width: 100%; height: 46%; z-index: -4; }
        .zs-hill { opacity: 0; animation: zsRise 1100ms cubic-bezier(.2,.8,.2,1) both; }
        .zs-hill-back { animation-delay: 80ms; } .zs-hill-mid { animation-delay: 200ms; } .zs-hill-front { animation-delay: 320ms; }
        .zs-window { fill: var(--yellow); opacity: 0; animation: zsWindow 3.2s ease-in-out infinite; }

        .zs-core { width: min(88vw, 360px); display: flex; flex-direction: column; align-items: center; transform: translateY(-4vh); }
        .zs-route { position: relative; width: min(100%, 320px); aspect-ratio: 280 / 142; }
        .zs-route svg { width: 100%; height: 100%; overflow: visible; }
        .zs-route-glow, .zs-route-line, .zs-route-dash, .zs-mask-line { fill: none; stroke-linecap: round; stroke-linejoin: round; }
        .zs-route-glow, .zs-route-line, .zs-mask-line { stroke-dasharray: 100; }
        .zs-mask-line { stroke: #fff; stroke-width: 14; }
        .zs-route-glow { stroke: rgba(255,194,68,.5); stroke-width: 22; filter: blur(9px); }
        .zs-route-line { stroke: var(--yellow); stroke-width: 10; }
        .zs-route-dash { stroke: rgba(255,255,255,.9); stroke-width: 1.6; stroke-dasharray: 5 13; }
        .zs-origin { fill: #fff; opacity: 0; transform-box: fill-box; transform-origin: center; animation: zsPop 500ms 260ms cubic-bezier(.34,1.56,.64,1) forwards; }
        .zs-dest { fill: var(--green); opacity: 0; transform-box: fill-box; transform-origin: center; animation: zsPop 600ms 1700ms cubic-bezier(.34,1.56,.64,1) forwards; }
        .zs-dest-core { fill: #fff; opacity: 0; animation: zsFade 300ms 1800ms ease-out forwards; }
        .zs-ring { fill: none; stroke: var(--green); stroke-width: 1.5; opacity: 0; transform-box: fill-box; transform-origin: center; }
        .zs-ring-a { animation: zsRipple 1300ms 1720ms ease-out forwards; }
        .zs-ring-b { animation: zsRipple 1300ms 1960ms ease-out forwards; }


        /* Anamorphic lens flare across the screen when the headlight arrives */
        .zs-flare { position: absolute; left: 50%; top: 76%; width: 160vw; height: 2px; transform: translate(-50%, -50%) scaleX(0); opacity: 0; pointer-events: none;
          background: linear-gradient(90deg, transparent, rgba(255,214,120,.0) 12%, rgba(255,226,150,.9) 50%, rgba(255,214,120,.0) 88%, transparent);
          filter: blur(.6px); box-shadow: 0 0 18px 4px rgba(255,194,68,.35); animation: zsFlare 900ms 1680ms cubic-bezier(.2,.8,.2,1) forwards; }

        .zs-title { position: relative; display: flex; align-items: baseline; margin-top: 4px; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; font-weight: 900; font-size: clamp(64px, 18vw, 84px); line-height: .95; overflow: hidden; padding: 0 .06em; }
        .zs-title span { opacity: 0; letter-spacing: .3em; filter: blur(14px); transform: translateY(10px); animation: zsTitle 900ms cubic-bezier(.16,1,.3,1) forwards; }
        .zs-title .zs-accent { color: var(--green); text-shadow: 0 0 28px rgba(0,160,130,.55); }
        .zs-sheen { position: absolute; top: 0; bottom: 0; left: -40%; width: 30%; transform: skewX(-18deg); background: linear-gradient(90deg, transparent, rgba(255,255,255,.65), transparent); mix-blend-mode: overlay; opacity: 0; animation: zsSheen 900ms 2500ms ease-in-out forwards; }

        .zs-tagline { display: flex; align-items: center; justify-content: center; gap: 12px; margin-top: 16px; font-size: 11px; font-weight: 800; letter-spacing: .34em; color: rgba(255,255,255,.78); }
        .zs-tagline span { opacity: 0; animation: zsTag 700ms 2450ms ease-out forwards; padding-left: .34em; }
        .zs-tagline b { display: block; height: 2px; width: 0; border-radius: 2px; background: var(--yellow); animation: zsRule 700ms 2450ms cubic-bezier(.2,.8,.2,1) forwards; }

        .zs-footer { position: absolute; left: 0; right: 0; bottom: calc(max(22px, env(safe-area-inset-bottom)) + 7vh); text-align: center; font-size: 9px; font-weight: 700; letter-spacing: .2em; color: rgba(255,255,255,.4); opacity: 0; animation: zsFade 700ms 2600ms ease-out forwards; }

        .zs-grain { position: absolute; inset: -50%; z-index: 5; pointer-events: none; opacity: .09; mix-blend-mode: overlay; animation: zsGrain 700ms steps(6) infinite;
          background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .9 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>"); }
        .zs-vignette { position: absolute; inset: 0; z-index: 6; pointer-events: none; background: radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,.55) 100%); }
        .zs-bar { position: absolute; left: 0; right: 0; height: 9vh; background: #000; z-index: 7; transition: transform 520ms cubic-bezier(.7,0,.2,1); }
        .zs-bar-top { top: 0; } .zs-bar-bottom { bottom: 0; }

        @keyframes zsFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes zsRise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes zsHorizon { from { opacity: 0; transform: translateX(-50%) scale(.8); } to { opacity: 1; transform: translateX(-50%) scale(1); } }
        @keyframes zsTwinkle { 0%, 100% { opacity: 0; } 50% { opacity: .85; } }
        @keyframes zsWindow { 0%, 100% { opacity: 0; } 20%, 60% { opacity: .95; } 75% { opacity: .35; } }
        @keyframes zsPop { from { opacity: 0; transform: scale(.1); } to { opacity: 1; transform: scale(1); } }
        @keyframes zsRipple { 0% { opacity: .85; transform: scale(1); } 100% { opacity: 0; transform: scale(4.2); } }
        @keyframes zsFlare { 0% { opacity: 0; transform: translate(-50%, -50%) scaleX(0); } 35% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -50%) scaleX(1); } }
        @keyframes zsTitle { to { opacity: 1; letter-spacing: -.045em; filter: blur(0); transform: translateY(0); } }
        @keyframes zsSheen { 0% { opacity: 0; left: -40%; } 20% { opacity: 1; } 100% { opacity: 0; left: 120%; } }
        @keyframes zsTag { to { opacity: 1; } }
        @keyframes zsRule { to { width: 26px; } }
        @keyframes zsPush { to { transform: translateY(-4vh) scale(1.12); opacity: 0; filter: blur(6px); } }
        @keyframes zsGrain { 0% { transform: translate(0,0); } 20% { transform: translate(-3%,2%); } 40% { transform: translate(2%,-3%); } 60% { transform: translate(-2%,-1%); } 80% { transform: translate(3%,3%); } 100% { transform: translate(0,0); } }

        @media (max-width: 360px) { .zs-route { } .zs-tagline { font-size: 10px; letter-spacing: .26em; } }
        @media (prefers-reduced-motion: reduce) {
          .zs *, .zs *::before, .zs *::after { animation-duration: 1ms !important; animation-delay: 0ms !important; transition-duration: 1ms !important; }
          .zs-grain { display: none; }
        }
      `}</style>
    </div>
  );
}
