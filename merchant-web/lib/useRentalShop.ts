'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import { fetchMerchantType } from './api/rentals';
import { getToken } from './api/client';

const KEY = 'zana-merchant-kind';
const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** What we remembered about this shop last time, so the right screen shows from the first paint. */
export function rememberedKind(): 'rental' | 'other' | null {
  try { const v = window.localStorage.getItem(KEY); return v === 'rental' || v === 'other' ? v : null; } catch { return null; }
}
export function rememberKind(k: 'rental' | 'other') { try { window.localStorage.setItem(KEY, k); } catch {} }
export function forgetKind() { try { window.localStorage.removeItem(KEY); } catch {} }

let cached: boolean | null = null;

/** true for a car rental shop, false for any other shop; null only while we truly do not know yet. */
export function useRentalShop(): boolean | null {
  const [v, setV] = useState<boolean | null>(cached);
  useIso(() => {
    if (cached !== null) return;
    const k = rememberedKind();
    if (k) setV(k === 'rental');
  }, []);
  useEffect(() => {
    if (!getToken()) return;
    let live = true;
    fetchMerchantType()
      .then(m => { const r = m.merchantType === 'CAR_RENTAL'; cached = r; rememberKind(r ? 'rental' : 'other'); if (live) setV(r); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return v;
}
