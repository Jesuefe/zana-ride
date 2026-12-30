'use client';

import { useEffect, useState } from 'react';
import { fetchMerchantType } from './api/rentals';
import { getToken } from './api/client';

let cached: boolean | null = null;

/** true once we know the signed-in merchant is a car rental shop; null while unknown. */
export function useRentalShop(): boolean | null {
  const [v, setV] = useState<boolean | null>(cached);
  useEffect(() => {
    if (cached !== null || !getToken()) return;
    let live = true;
    fetchMerchantType()
      .then(m => { cached = m.merchantType === 'CAR_RENTAL'; if (live) setV(cached); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return v;
}
