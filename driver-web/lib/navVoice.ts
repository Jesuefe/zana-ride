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
