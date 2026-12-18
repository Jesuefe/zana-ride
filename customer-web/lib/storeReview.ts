// Asks for a Play Store rating inside the app (Google's own in-app review sheet), but only
// after a happy moment and never nagging. Does nothing in a browser, and does nothing in an
// installed copy that doesn't have the review plugin yet, so it is safe to ship before the next build.
const KEY = 'zana_store_review';
const MIN_DAYS_BETWEEN = 90;
const MIN_HAPPY_RATINGS = 2; // the second good rating, not the first

type State = { happy: number; askedAt: number | null };
function load(): State { try { return { happy: 0, askedAt: null, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { happy: 0, askedAt: null }; } }
function save(s: State) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }

export function isAndroidApp(): boolean {
  const cap = typeof window !== 'undefined' ? (window as any).Capacitor : null;
  return !!cap?.isNativePlatform?.() && cap.getPlatform?.() === 'android';
}

/** Call after a rider submits a rating. Returns true if the review sheet was requested. */
export async function maybeAskForStoreReview(score: number): Promise<boolean> {
  if (!isAndroidApp() || score < 4) return false;
  const s = load();
  s.happy += 1;
  const recently = s.askedAt != null && Date.now() - s.askedAt < MIN_DAYS_BETWEEN * 86_400_000;
  if (s.happy < MIN_HAPPY_RATINGS || recently) { save(s); return false; }
  const plugin = (window as any).Capacitor?.Plugins?.InAppReview;
  if (!plugin?.requestReview) { save(s); return false; } // old app copy: try again after the next update
  try {
    await plugin.requestReview();
    s.askedAt = Date.now();
    s.happy = 0;
    save(s);
    return true;
  } catch { save(s); return false; }
}

/** Explicit "Rate Zana" link, for a button the rider taps on purpose. */
export function openPlayStorePage() {
  const url = 'https://play.google.com/store/apps/details?id=rw.zanaride.app';
  try { window.open(`market://details?id=rw.zanaride.app`, '_system'); } catch { window.open(url, '_blank'); }
}

/** The "Rate Zana" button: tries Google's in-app review sheet first (Play only shows it
 *  sometimes), then falls back to opening the Play Store page so the tap always does something. */
export async function rateZanaNow(): Promise<void> {
  const plugin = (window as any).Capacitor?.Plugins?.InAppReview;
  const started = Date.now();
  try { if (plugin?.requestReview) await plugin.requestReview(); } catch { /* fall through */ }
  // The sheet resolves quickly when Google decides not to show it, so open the store page then.
  if (!plugin?.requestReview || Date.now() - started < 1500) openPlayStorePage();
}
