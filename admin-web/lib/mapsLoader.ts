let loadPromise: Promise<void> | null = null;

export function loadGoogleMaps(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if ((window as any).google?.maps?.Map) return Promise.resolve();
  if (loadPromise) return loadPromise;
  loadPromise = new Promise((resolve, reject) => {
    const callbackName = '__zanaAdminMapsReady';
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) { loadPromise = null; reject(error); } else resolve();
    };
    const timeout = setTimeout(() => finish(new Error('Google Maps did not respond within 15 seconds. Check network access, API key restrictions and Maps JavaScript API billing.')), 15000);
    (window as any)[callbackName] = () => finish();
    const existing = document.querySelector('script[src*="maps.googleapis.com"]') as HTMLScriptElement | null;
    if (existing) {
      const poll = setInterval(() => { if ((window as any).google?.maps?.Map) { clearInterval(poll); finish(); } }, 150);
      existing.addEventListener('error', () => { clearInterval(poll); finish(new Error('Google Maps script failed to download.')); }, { once: true });
      return;
    }
    // Browser key (public by design, restricted by referrer in Google Cloud). Falls back to it because the
    // Cloudflare build does not receive the NEXT_PUBLIC variable, which left every admin map blank.
    const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || 'AIzaSyD4o-fXIpmGozrClaP1niC407cgRCrzSTI';
    if (!key) { finish(new Error('Google Maps key is not configured. Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY for the admin build.')); return; }
    const script = document.createElement('script');
    script.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&libraries=geometry,places&loading=async&callback=' + callbackName + '&v=3';
    script.async = true; script.defer = true;
    script.onerror = () => finish(new Error('Google Maps script failed to download.'));
    document.head.appendChild(script);
  });
  return loadPromise;
}
