'use client';

import { say as speakNav, chime, preloadClips, playClips, distanceClip, actionClip } from '../lib/navVoice';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, CornerUpLeft, CornerUpRight, Flag, Navigation, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { api, API_BASE_URL } from '../lib/api/client';
import { getStoredLang, tt } from '../lib/lang';
import { navText } from '../lib/navText';

type LatLng = { lat: number; lng: number };
type Step = { instruction: string; distance: number; name: string; type: string; modifier: string | null; lat: number; lng: number };
type Route = { distance: number; duration: number; geometry: [number, number][]; steps: Step[] };

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;
export function meters(a: LatLng, b: LatLng) {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// Diagnostics: every spoken direction and every step change is written to the server log, so a wrong
// left/right call can be traced to the exact step, side and position afterwards.
const vlog = (stage: string, msg: string) => {
  try {
    fetch(`${API_BASE_URL}/maps/log`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage, msg: msg.slice(0, 290), ua: navigator.userAgent }) }).catch(() => {});
  } catch { /* diagnostics only */ }
};
const say = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`);
const OFF_ROUTE_M = 80;
const ADVANCE_M = 25;

function Icon({ step }: { step: Step }) {
  if (step.type === 'arrive') return <Flag size={22} />;
  const m = step.modifier ?? '';
  if (m.includes('left')) return <CornerUpLeft size={22} />;
  if (m.includes('right')) return <CornerUpRight size={22} />;
  if (m === 'uturn') return <RotateCcw size={22} />;
  return <ArrowUp size={22} />;
}

/**
 * Turn-by-turn banner. Routes come from our own server (OpenStreetMap routing, free),
 * the next turn is announced by voice, and a new route is fetched if the driver leaves it.
 */
export default function TurnByTurn({ position, target }: { position: LatLng | null; target: LatLng | null }) {
  const lang = getStoredLang();
  const withStreet = (st: Step) => navText(st, lang);
  const [route, setRoute] = useState<Route | null>(null);
  const [idx, setIdx] = useState(1); // step 0 is "depart"; the first manoeuvre to show is step 1
  const [error, setError] = useState(false);
  const [voice, setVoice] = useState(true);
  const [rerouting, setRerouting] = useState(false);
  const voiceRef = useRef(true);
  voiceRef.current = voice;
  const lastFetch = useRef(0);
  const fetching = useRef(false);
  const offCount = useRef(0);
  const spoken = useRef<string>('');
  const targetKey = target ? `${target.lat.toFixed(5)},${target.lng.toFixed(5)}` : '';

  const load = async (from: LatLng, to: LatLng) => {
    if (fetching.current) return;
    fetching.current = true; lastFetch.current = Date.now();
    setTimeout(() => setRerouting(false), 6000); // never leave the notice up if the request hangs
    try {
      const r = await api.get<Route>(`/driver/navigation/route?fromLat=${from.lat}&fromLng=${from.lng}&toLat=${to.lat}&toLng=${to.lng}`);
      vlog('voice-route', `new route ${r.steps.length} steps first=${r.steps[1]?.type}/${r.steps[1]?.modifier ?? '-'} "${r.steps[1]?.instruction ?? ''}" from=${from.lat.toFixed(5)},${from.lng.toFixed(5)}`);
      setRoute(r); setIdx(Math.min(1, Math.max(0, r.steps.length - 1))); setError(false); spoken.current = '';
    } catch { setError(true); }
    finally { fetching.current = false; setRerouting(false); }
  };

  // New destination: get a fresh route.
  useEffect(() => {
    setRoute(null); setIdx(1); offCount.current = 0;
    if (position && target) void load(position, target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, !!position]);

  // Follow the driver: advance steps, notice when they leave the route.
  useEffect(() => {
    if (!route || !position || !target) return;
    const step = route.steps[idx];
    if (step && meters(position, step) < ADVANCE_M && idx < route.steps.length - 1) {
      const nx = route.steps[idx + 1];
      vlog('voice-step', `passed ${idx}:${step.type}/${step.modifier ?? '-'} -> now ${idx + 1}:${nx.type}/${nx.modifier ?? '-'} "${nx.instruction}" pos=${position.lat.toFixed(5)},${position.lng.toFixed(5)}`);
      setIdx(i => i + 1); return;
    }

    let min = Infinity;
    for (const [lng, lat] of route.geometry) { const d = meters(position, { lat, lng }); if (d < min) min = d; }
    offCount.current = min > OFF_ROUTE_M ? offCount.current + 1 : 0;
    if (offCount.current >= 2 && Date.now() - lastFetch.current > 10000) {
      offCount.current = 0;
      // Tell the driver straight away that they left the route, then fetch a new one.
      setRerouting(true);
      if (voiceRef.current && playClips(['rerouting'], lang)) { /* recorded voice */ }
      else if (voiceRef.current) speakNav(lang === 'fr' ? 'Recalcul de l’itinéraire' : lang === 'rw' ? 'Turimo gushaka indi nzira' : 'Rerouting', lang === 'rw' ? 'rw-RW' : lang === 'fr' ? 'fr-FR' : 'en-US', 'offroute');
      else chime('offroute');
      void load(position, target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position?.lat, position?.lng]);

  const step = route?.steps[idx];
  const toTurn = route && step && position ? meters(position, step) : null;

  // Phones only let a page speak after the user has touched it once. Unlock on the first touch
  // (a silent utterance), so turn directions are audible from then on.
  useEffect(() => { void preloadClips(lang); }, [lang]);
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try { window.speechSynthesis.getVoices(); } catch { /* ignore */ }
    const unlock = () => {
      try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis.speak(u); } catch { /* ignore */ }
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('touchstart', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('touchstart', unlock, true);
    return () => { window.removeEventListener('pointerdown', unlock, true); window.removeEventListener('touchstart', unlock, true); };
  }, []);

  // Voice: once when a turn is about 200 m away and once right at it.
  useEffect(() => {
    if (!voice || !step || toTurn == null || typeof window === 'undefined' ) return;
    const stage = toTurn < 40 ? 'now' : toTurn < 220 ? 'soon' : toTurn < 520 && step.distance > 700 ? 'far' : '';
    if (!stage) return;
    const key = `${idx}:${stage}`;
    if (spoken.current === key) return;
    spoken.current = key;
    vlog('voice-say', `idx=${idx}/${route?.steps.length ?? 0} ${stage} ${step.type}/${step.modifier ?? '-'} clip=${actionClip(step.type, step.modifier) ?? '-'} toTurn=${Math.round(toTurn)} "${step.instruction}" pos=${position?.lat.toFixed(5)},${position?.lng.toFixed(5)}`);
    // Recorded voice (English; Kinyarwanda test set) first; speech / chime only if a clip is missing.
    if (lang === 'en' || lang === 'rw') {
      const act = actionClip(step.type, step.modifier);
      let clips: string[] = [];
      if (act) {
        if (step.type === 'arrive') clips = stage === 'now' ? ['arrived'] : ['destination_ahead'];
        else clips = stage === 'now' ? [act] : [distanceClip(stage === 'far' ? 500 : 200), act];
      }
      if (clips.length && playClips(clips, lang)) return;
    }
    if (stage === 'far') return; // the spoken fallback only handles the 200 m and at-the-turn calls
    const text = step.type === 'arrive' ? (stage === 'now' ? step.instruction : (lang === 'en' ? `Your destination is ${say(toTurn)} ahead` : tt('Your destination is ahead', lang))) : stage === 'soon' ? `In ${say(toTurn)}, ${withStreet(step)}` : withStreet(step);
    const want = lang === 'rw' ? 'rw' : lang === 'fr' ? 'fr' : 'en';
    let tag = want === 'rw' ? 'rw-RW' : want === 'fr' ? 'fr-FR' : 'en-US';
    let spokenText = text;
    try {
      const have = 'speechSynthesis' in window && window.speechSynthesis.getVoices().some((v) => v.lang.toLowerCase().startsWith(want));
      if (!have && lang !== 'en') { tag = 'en-US'; spokenText = navText(step, 'en'); } // no voice for this language: speak English
    } catch { /* ignore */ }
    speakNav(spokenText, tag, 'turn');
  }, [toTurn != null ? Math.floor(toTurn / 20) : null, idx, voice]);

  const next = route?.steps[idx + 1];
  const reroutingLabel = lang === 'fr' ? 'Hors itinéraire — recalcul…' : lang === 'rw' ? 'Wavuye mu nzira — turashaka indi…' : 'Off route — finding a new way…';
  const headline = step ? (step.type === 'arrive' && toTurn != null && toTurn > 40 ? tt('Your destination is ahead', lang) : withStreet(step)) : '';
  if (!target) return null;
  return (
    <div className="pointer-events-none absolute left-3 right-20 top-3 z-40 flex justify-center">
      <div className="pointer-events-auto w-full max-w-md overflow-hidden rounded-2xl bg-[#0F5C52] text-white shadow-xl">
        {rerouting && (
          <div className="bg-[#B45309] px-4 py-2 text-center text-sm font-extrabold">{reroutingLabel}</div>
        )}
        {step ? (
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="shrink-0 scale-125"><Icon step={step} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-3xl font-black leading-none">{toTurn != null ? say(toTurn) : say(step.distance)}</p>
              <p className="mt-1 line-clamp-2 text-base font-bold leading-tight">{headline}</p>
            </div>
            <button type="button" onClick={() => { const turningOn = !voice; setVoice(turningOn); if (turningOn && playClips(['voice_on'], lang)) { /* recorded voice */ } else if (turningOn) speakNav(lang === 'fr' ? 'Guidage vocal activé' : lang === 'rw' ? 'Ijwi ryafunguye' : 'Voice guidance on', lang === 'rw' ? 'rw-RW' : lang === 'fr' ? 'fr-FR' : 'en-US', 'turn'); }} aria-label={voice ? tt('Mute voice', lang) : tt('Unmute voice', lang)} className="shrink-0 self-start rounded-full bg-white/20 p-2">
              {voice ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3 px-4 py-3">
            <Navigation size={26} className="shrink-0" />
            <p className="flex-1 text-sm font-semibold">{error ? tt('Directions unavailable. Use the map line.', lang) : tt('Finding the best route…', lang)}</p>
          </div>
        )}
        {next && step?.type !== 'arrive' && (
          <div className="flex items-center gap-2 bg-black/25 px-4 py-1.5 text-xs font-semibold">
            <span className="opacity-80">{tt('Then', lang)}</span>
            <span className="shrink-0"><Icon step={next} /></span>
            <span className="truncate">{withStreet(next)}</span>
          </div>
        )}
      </div>
    </div>
  );
}
