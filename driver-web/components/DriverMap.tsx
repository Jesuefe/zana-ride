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
  const why = typeof window !== 'undefined' ? (() => { try { return sessionStorage.getItem('zanaMapWhy') ?? ''; } catch { return ''; } })() : '';
  return fallback ? <div style={{ position: 'relative', width: '100%', height: props.height }}><GoogleDriverMap {...props} />{why && <div style={{ position: 'absolute', top: 4, left: 4, zIndex: 20, fontSize: 9, color: '#6B7280', background: 'rgba(255,255,255,0.85)', borderRadius: 6, padding: '1px 5px', maxWidth: '70%' }}>{why}</div>}</div> : <ZanaMap {...props} onUnavailable={() => setFallback(true)} />;
}
