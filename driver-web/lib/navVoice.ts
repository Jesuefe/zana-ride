'use client';

// Turn-by-turn sound for the driver app. Three layers, tried in this order:
//  1. The phone's own text-to-speech through the app shell (works inside the Android app once the
//     shell includes the TextToSpeech plugin).
//  2. The browser's speechSynthesis (works in Chrome / Safari).
//  3. A short two-tone chime, so a driver still hears that "something is happening" when the phone
//     cannot speak (many Android WebViews have no speech voices). A different chime marks a turn
//     and a lost route.
let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) { const AC = window.AudioContext || (window as any).webkitAudioContext; if (!AC) return null; ctx = new AC(); }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function chime(kind: 'turn' | 'offroute') {
  try {
    const a = audio(); if (!a) return;
    const tones = kind === 'turn' ? [880, 1175] : [660, 440, 660, 440];
    const len = kind === 'turn' ? 0.16 : 0.14;
    tones.forEach((f, i) => {
      const t = a.currentTime + i * (len + 0.04);
      const o = a.createOscillator(); const g = a.createGain();
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(a.destination);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.7, t + 0.02); g.gain.linearRampToValueAtTime(0, t + len);
      o.start(t); o.stop(t + len + 0.02);
    });
  } catch { /* sound is a bonus */ }
  try { navigator.vibrate?.(kind === 'turn' ? 120 : [160, 80, 160]); } catch { /* ignore */ }
}

let nativeTts: any = undefined;
function nativeSpeech(): any {
  if (nativeTts !== undefined) return nativeTts;
  try {
    const cap = (window as any).Capacitor;
    nativeTts = cap?.isPluginAvailable?.('TextToSpeech') ? cap.registerPlugin('TextToSpeech') : null;
  } catch { nativeTts = null; }
  return nativeTts;
}

/** Speak `text`; if nothing starts speaking within 1.2 s, play the chime instead. */
export function say(text: string, langTag: string, fallback: 'turn' | 'offroute' = 'turn') {
  try {
    const native = nativeSpeech();
    if (native?.speak) {
      native.stop?.().catch?.(() => {});
      native.speak({ text, lang: langTag, rate: 1, pitch: 1, volume: 1, category: 'ambient' }).catch(() => chime(fallback));
      return;
    }
  } catch { /* fall through */ }
  try {
    if (!('speechSynthesis' in window)) { chime(fallback); return; }
    window.speechSynthesis.cancel(); window.speechSynthesis.resume();
    const u = new SpeechSynthesisUtterance(text); u.lang = langTag; u.volume = 1; u.rate = 1;
    let started = false;
    u.onstart = () => { started = true; };
    setTimeout(() => { try { window.speechSynthesis.speak(u); } catch { chime(fallback); } }, 80);
    setTimeout(() => { if (!started) { try { window.speechSynthesis.cancel(); } catch { /* ignore */ } chime(fallback); } }, 1300);
  } catch { chime(fallback); }
}

// ---- Recorded voice (English) ---------------------------------------------------------------
// Short pre-made clips in /voice/en, decoded once and played through the same audio context as the
// chimes (which works inside the Android app). Returns false when a clip is missing, so the caller
// can fall back to speech or a chime.
const CLIPS = ['in_50','in_100','in_150','in_200','in_300','in_400','in_500','in_800','in_1km','in_2km','turn_left','turn_right','slight_left','slight_right','sharp_left','sharp_right','uturn','straight','roundabout_enter','roundabout_exit','merge','arrived','rerouting','destination_ahead','voice_on','off_route'];
const buffers: Record<string, Record<string, AudioBuffer>> = {};
const loadingByLang: Record<string, Promise<void>> = {};
export const CLIP_LANGS = ['en', 'rw'];
let playing: AudioBufferSourceNode[] = [];

export function preloadClips(lang: string = 'en'): Promise<void> {
  if (!CLIP_LANGS.includes(lang)) return Promise.resolve();
  if (lang in loadingByLang) return loadingByLang[lang];
  const a = audio();
  if (!a) return Promise.resolve();
  buffers[lang] = buffers[lang] ?? {};
  loadingByLang[lang] = Promise.all(CLIPS.map(async (n) => {
    try {
      const r = await fetch(`/voice/${lang}/${n}.mp3`);
      if (!r.ok) return;
      buffers[lang][n] = await a.decodeAudioData(await r.arrayBuffer());
    } catch { /* a missing clip just means a fallback */ }
  })).then(() => undefined);
  return loadingByLang[lang];
}

export function hasClips(names: string[], lang: string = 'en'): boolean { const b = buffers[lang]; return !!b && names.length > 0 && names.every((n) => !!b[n]); }

/** Plays the clips one after another. Returns false (and plays nothing) if any clip is not loaded. */
export function playClips(names: string[], lang: string = 'en'): boolean {
  const a = audio();
  if (!a || !hasClips(names, lang)) return false;
  const b = buffers[lang];
  try {
    playing.forEach((s) => { try { s.stop(); } catch { /* ignore */ } });
    playing = [];
    let t = a.currentTime + 0.05;
    for (const n of names) {
      const src = a.createBufferSource();
      src.buffer = b[n];
      src.connect(a.destination);
      src.start(t);
      playing.push(src);
      t += b[n].duration + 0.12;
    }
    return true;
  } catch { return false; }
}

/** Distance clip for "in about N meters" (nearest set we recorded). */
export function distanceClip(m: number): string {
  const set: [number, string][] = [[50,'in_50'],[100,'in_100'],[150,'in_150'],[200,'in_200'],[300,'in_300'],[400,'in_400'],[500,'in_500'],[800,'in_800'],[1000,'in_1km'],[2000,'in_2km']];
  let best = set[0];
  for (const c of set) if (Math.abs(c[0] - m) < Math.abs(best[0] - m)) best = c;
  return best[1];
}

/** Action clip for a routing step. */
export function actionClip(type: string, modifier: string | null): string | null {
  if (type === 'arrive') return 'arrived';
  if (type === 'roundabout' || type === 'rotary') return 'roundabout_enter';
  if (type === 'exit roundabout' || type === 'exit rotary') return 'roundabout_exit';
  if (type === 'merge') return 'merge';
  if (type === 'turn' || type === 'continue' || type === 'end of road' || type === 'fork' || type === 'on ramp' || type === 'off ramp') {
    switch (modifier) {
      case 'left': return 'turn_left';
      case 'right': return 'turn_right';
      case 'slight left': return 'slight_left';
      case 'slight right': return 'slight_right';
      case 'sharp left': return 'sharp_left';
      case 'sharp right': return 'sharp_right';
      case 'uturn': return 'uturn';
      default: return 'straight';
    }
  }
  return null;
}
