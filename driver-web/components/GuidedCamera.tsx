'use client';

import { useEffect, useRef, useState } from 'react';
import { X, Loader2, RotateCcw, Check } from 'lucide-react';

export type GuideKind = 'car-front' | 'car-side' | 'car-rear' | 'car-inside' | 'car-dash' | 'plate' | 'bike-front' | 'bike-side' | 'bike-rear' | 'bike-dash' | 'helmets' | 'selfie';
export type Capture = { source: 'CAMERA' | 'CAMERA_FALLBACK'; takenAt: string; shot?: string; lat: number | null; lng: number | null; sharpness: number; brightness: number };

const DASH = 'rgba(255,255,255,.8)';
function Guide({ kind }: { kind: GuideKind }) {
  const s = { fill: 'none', stroke: DASH, strokeWidth: 3, strokeDasharray: '8 7', strokeLinecap: 'round' as const };
  switch (kind) {
    case 'selfie': return <ellipse cx="195" cy="330" rx="115" ry="150" {...s} />;
    case 'plate': return <rect x="60" y="300" width="270" height="110" rx="10" {...s} />;
    case 'helmets': return <g {...s}><circle cx="120" cy="330" r="62" /><circle cx="270" cy="330" r="62" /></g>;
    case 'car-side': return <g {...s}><path d="M30 420Q30 380 75 370L115 320Q130 305 170 305H250Q290 308 310 345L345 370Q362 380 362 420Z" /><circle cx="105" cy="425" r="30" /><circle cx="290" cy="425" r="30" /></g>;
    case 'car-front': case 'car-rear': return <g {...s}><path d="M85 430Q85 335 125 322L148 268Q160 245 195 245T242 268L265 322Q305 335 305 430Z" /><rect x="160" y="392" width="70" height="24" rx="4" /></g>;
    case 'car-inside': return <g {...s}><rect x="50" y="270" width="290" height="190" rx="24" /><path d="M110 300Q195 270 280 300" /></g>;
    case 'car-dash': case 'bike-dash': return <g {...s}><rect x="70" y="300" width="250" height="130" rx="20" /><circle cx="195" cy="365" r="44" /></g>;
    case 'bike-side': return <g {...s}><circle cx="100" cy="420" r="48" /><circle cx="295" cy="420" r="48" /><path d="M100 420L160 350H230L295 420M160 350L140 312L182 306M230 350L250 298L285 298" /></g>;
    case 'bike-front': case 'bike-rear': return <g {...s}><path d="M195 250V440M140 300H250M165 300Q195 268 225 300" /><circle cx="195" cy="455" r="24" /></g>;
  }
}

/** Mean brightness and a sharpness score (variance of a Laplacian) from a small copy of the picture. */
function measure(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
  const w = 96, h = Math.max(1, Math.round(96 * (video.videoHeight / Math.max(1, video.videoWidth))));
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < w * h; i++) { const v = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; g[i] = v; sum += v; }
  const brightness = sum / (w * h);
  let lap = 0, lapSq = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    lap += v; lapSq += v * v; n++;
  }
  const sharpness = n ? lapSq / n - (lap / n) ** 2 : 0;
  return { brightness, sharpness };
}

export const MIN_SHARPNESS = 12;
export const MIN_BRIGHTNESS = 45;
export const MAX_BRIGHTNESS = 225;

/**
 * Live camera for verification photos: no gallery, a dotted frame to line the vehicle up with, and
 * a shutter that only works when the picture is bright enough and sharp. Each photo carries the
 * time and place it was taken.
 */
export default function GuidedCamera({ title, hint, guide, shotKey, facing = 'environment', step, onCapture, onClose }: {
  title: string; hint: string; guide: GuideKind; shotKey: string; facing?: 'environment' | 'user'; step?: string;
  onCapture: (dataUrl: string, capture: Capture) => void; onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const probe = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const place = useRef<{ lat: number | null; lng: number | null }>({ lat: null, lng: null });
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState('');
  const [quality, setQuality] = useState<{ brightness: number; sharpness: number } | null>(null);
  const [preview, setPreview] = useState<{ url: string; capture: Capture } | null>(null);
  const fallbackRef = useRef<HTMLInputElement>(null);

  const stop = () => { streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; };

  const start = async () => {
    stop(); setStarting(true); setError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false }); }
      catch (first: any) {
        if (first?.name === 'NotAllowedError' || first?.name === 'SecurityError') throw first;
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
    } catch (e: any) {
      setError(e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
        ? 'Camera access is blocked. Allow the camera for Zana in your phone settings.'
        : 'Could not open the camera. Try again, or use the phone camera button below.');
    } finally { setStarting(false); }
  };

  useEffect(() => {
    start();
    try { navigator.geolocation?.getCurrentPosition(p => { place.current = { lat: p.coords.latitude, lng: p.coords.longitude }; }, () => {}, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }); } catch { /* best effort */ }
    return stop;
  }, [facing]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.videoWidth === 0 || preview) return;
      if (!probe.current) probe.current = document.createElement('canvas');
      const m = measure(v, probe.current);
      if (m) setQuality(m);
    }, 500);
    return () => window.clearInterval(id);
  }, [preview]);

  const problem = !quality ? 'Getting the picture ready…'
    : quality.brightness < MIN_BRIGHTNESS ? 'Too dark. Move to better light.'
    : quality.brightness > MAX_BRIGHTNESS ? 'Too bright. Avoid direct glare.'
    : quality.sharpness < MIN_SHARPNESS ? 'Hold steady. The picture is blurry.'
    : '';
  const good = !!quality && !problem;

  const shoot = () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0) return;
    const max = 1280, scale = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    const capture: Capture = { source: 'CAMERA', takenAt: new Date().toISOString(), shot: shotKey, lat: place.current.lat, lng: place.current.lng, sharpness: Math.round(quality?.sharpness ?? 0), brightness: Math.round(quality?.brightness ?? 0) };
    setPreview({ url: c.toDataURL('image/jpeg', 0.85), capture });
    stop();
  };

  // Fallback for phones whose WebView cannot open a live camera: the system camera, and only a photo taken in the last 2 minutes.
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    if (Date.now() - file.lastModified > 2 * 60_000) { setError('That photo is not new. Take the photo now with the camera.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
        setError(''); stop();
        setPreview({ url: c.toDataURL('image/jpeg', 0.85), capture: { source: 'CAMERA_FALLBACK', takenAt: new Date(file.lastModified).toISOString(), shot: shotKey, lat: place.current.lat, lng: place.current.lng, sharpness: 0, brightness: 0 } });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  if (preview) return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-black">
      <div className="px-5 pt-5 text-white"><p className="font-black">{title}</p><p className="text-xs text-white/60">Is the whole {guide === 'selfie' ? 'face' : 'shot'} clear?</p></div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-4"><img src={preview.url} alt="" className="max-h-full max-w-full rounded-2xl object-contain" /></div>
      <div className="flex items-center justify-between bg-black p-5">
        <button onClick={() => { setPreview(null); start(); }} className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white" aria-label="Retake"><RotateCcw size={22} /></button>
        <button onClick={() => { onCapture(preview.url, preview.capture); }} className="flex h-14 items-center gap-2 rounded-full bg-[#00A082] px-7 font-black text-white"><Check size={20} />Use photo</button>
        <button onClick={onClose} className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white" aria-label="Close"><X size={22} /></button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-black">
      <div className="flex items-center justify-between px-4 pb-2 pt-5 text-white">
        <button onClick={onClose} aria-label="Close" className="p-1"><X size={24} /></button>
        <div className="text-center"><p className="text-[15px] font-black">{title}</p>{step && <p className="text-[11px] font-bold text-white/60">{step}</p>}</div>
        <span className="w-8" />
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
        <svg viewBox="0 0 390 600" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full"><Guide kind={guide} /></svg>
        {starting && <div className="absolute inset-0 flex items-center justify-center text-white"><Loader2 className="animate-spin" size={30} /></div>}
        <div className="absolute inset-x-4 top-3 rounded-2xl bg-black/55 px-4 py-2 text-center text-[13px] font-bold text-white">{hint}</div>
        {!error && <div className={'absolute bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-2xl px-4 py-2 text-[13px] font-black ' + (good ? 'bg-black/60 text-[#5ff0b0]' : 'bg-black/60 text-amber-300')}>{good ? 'Hold steady · picture is good' : problem}</div>}
        {error && <div className="absolute inset-x-5 bottom-6 rounded-2xl bg-white p-4"><p className="text-sm font-semibold text-gray-900">{error}</p><button onClick={start} className="mt-3 h-11 w-full rounded-xl bg-[#00A082] text-sm font-black text-white">Try again</button></div>}
      </div>
      <div className="flex items-center justify-between bg-black px-6 py-5">
        <button onClick={() => fallbackRef.current?.click()} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-center text-[9px] font-bold leading-tight text-white">Phone camera</button>
        <button onClick={shoot} disabled={starting || !!error || !good} aria-label="Take photo" className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white disabled:opacity-35"><span className={'h-14 w-14 rounded-full ' + (good ? 'bg-white' : 'bg-white/40')} /></button>
        <span className="w-12" />
      </div>
      <p className="bg-black pb-4 text-center text-[11px] font-semibold text-white/50">Time and place are saved with each photo</p>
      <input ref={fallbackRef} type="file" accept="image/*" capture={facing} className="hidden" onChange={onFile} />
    </div>
  );
}
