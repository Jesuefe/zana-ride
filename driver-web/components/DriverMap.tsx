'use client';

import { useState } from 'react';
import GoogleDriverMap from './GoogleDriverMap';
import ZanaMap from './ZanaMap';

type Props = React.ComponentProps<typeof GoogleDriverMap>;

/**
 * Zana Maps (our own OpenStreetMap tiles + Valhalla routing) is the default.
 * If the tile server is unreachable the Google map takes over automatically.
 * Set NEXT_PUBLIC_MAP_ENGINE=google to force Google.
 */
export default function DriverMap(props: Props) {
  const [fallback, setFallback] = useState(process.env.NEXT_PUBLIC_MAP_ENGINE === 'google');
  return fallback ? <GoogleDriverMap {...props} /> : <ZanaMap {...props} onUnavailable={() => setFallback(true)} />;
}
