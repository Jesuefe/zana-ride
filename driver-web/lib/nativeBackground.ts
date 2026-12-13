// Bridge to the Android wrapper (window.ZanaNative). Everything here is a
// harmless no-op in a normal browser.
type ZanaNativeBridge = {
  setOnline?: (online: boolean) => void;
  bringToFront?: () => void;
  ensureBackgroundSetup?: () => void;
};

function bridge(): ZanaNativeBridge | null {
  if (typeof window === 'undefined') return null;
  return ((window as unknown as { ZanaNative?: ZanaNativeBridge }).ZanaNative) ?? null;
}

export function setNativeOnline(online: boolean) {
  try {
    const b = bridge();
    b?.setOnline?.(online);
    if (online) b?.ensureBackgroundSetup?.();
  } catch { /* never block going online */ }
}

export function bringAppToFront() {
  try { bridge()?.bringToFront?.(); } catch { /* ignore */ }
}
