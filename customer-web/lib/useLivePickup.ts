'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getLivePosition, type Coords } from './location';
import { reverseGeocode } from './geocode';

export type PickupStatus = 'locating' | 'ready' | 'failed';

// A pickup the rider chose on purpose is remembered while they move between the
// home, search and fares screens (and back), so going back never forgets it.
const MANUAL_KEY = 'zana_manual_pickup';
const MANUAL_TTL_MS = 30 * 60_000;
type StoredPickup = { lat: number; lng: number; address: string | null; at: number };
function readManual(): StoredPickup | null {
  try {
    const raw = window.sessionStorage.getItem(MANUAL_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as StoredPickup;
    if (typeof v.lat !== 'number' || typeof v.lng !== 'number' || Date.now() - v.at > MANUAL_TTL_MS) return null;
    return v;
  } catch { return null; }
}
export function rememberManualPickup(c: { lat: number; lng: number }, address: string | null) {
  writeManual({ lat: c.lat, lng: c.lng, address, at: Date.now() });
}
function writeManual(v: StoredPickup | null) {
  try {
    if (v) window.sessionStorage.setItem(MANUAL_KEY, JSON.stringify(v));
    else window.sessionStorage.removeItem(MANUAL_KEY);
  } catch { /* storage blocked: the pickup just won't be remembered */ }
}

// Live pickup for booking screens. `pickup` stays null until a real GPS fix
// arrives (or the rider deliberately sets one with `setManual`); if the fix
// fails, status is 'failed' and the screen must say so and offer `retry`.
export function useLivePickup(enabled = true) {
  const [pickup, setPickup] = useState<Coords | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [status, setStatus] = useState<PickupStatus>('locating');
  const attempt = useRef(0);

  const manualRef = useRef<{ lat: number; lng: number } | null>(null);

  const resolveAddress = useCallback((c: Coords, id: number) => {
    reverseGeocode(c.lat, c.lng).then((a) => {
      if (id !== attempt.current || !a) return;
      setAddress(a);
      const m = manualRef.current;
      if (m && m.lat === c.lat && m.lng === c.lng) writeManual({ lat: c.lat, lng: c.lng, address: a, at: Date.now() });
    });
  }, []);

  // Runs one GPS attempt. State is only set from the async callback.
  const run = useCallback(() => {
    const id = ++attempt.current;
    getLivePosition().then((c) => {
      if (id !== attempt.current) return;
      if (c) {
        setPickup(c);
        setStatus('ready');
        resolveAddress(c, id);
      } else {
        setPickup(null);
        setStatus('failed');
      }
    });
  }, [resolveAddress]);

  const retry = useCallback(() => {
    manualRef.current = null;
    writeManual(null);
    setStatus('locating');
    setAddress(null);
    run();
  }, [run]);

  // A rider-chosen pickup (typed search or dragged pin) replaces the GPS one
  // and cancels any fix still in flight.
  const setManual = useCallback((c: Coords, knownAddress?: string) => {
    const id = ++attempt.current;
    manualRef.current = { lat: c.lat, lng: c.lng };
    setPickup({ lat: c.lat, lng: c.lng });
    setStatus('ready');
    writeManual({ lat: c.lat, lng: c.lng, address: knownAddress ?? null, at: Date.now() });
    if (knownAddress) setAddress(knownAddress);
    else {
      setAddress(null);
      resolveAddress(c, id);
    }
  }, [resolveAddress]);

  useEffect(() => {
    if (!enabled) return;
    const saved = readManual();
    if (saved) {
      const id = ++attempt.current;
      manualRef.current = { lat: saved.lat, lng: saved.lng };
      setPickup({ lat: saved.lat, lng: saved.lng });
      setStatus('ready');
      if (saved.address) setAddress(saved.address);
      else resolveAddress({ lat: saved.lat, lng: saved.lng }, id);
    } else {
      run();
    }
    const ref = attempt;
    return () => { ref.current++; };
  }, [run, enabled, resolveAddress]);

  return { pickup, address, status, retry, setManual };
}
