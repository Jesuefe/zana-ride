'use client';

import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { getToken } from '../../lib/api/client';

/**
 * One socket for the whole Safety Center. Handlers are kept in a ref so the
 * connection is created once and never torn down because a callback changed
 * (the old page reconnected every time the alert count changed).
 */
export function useSafetyFeed(enabled: boolean, handlers: { onAlert: (p: any) => void; onStatus: () => void; onFallbackPoll: () => void; onNotification?: () => void }) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const token = getToken();
    if (!token) return;
    const base = process.env.NEXT_PUBLIC_API_URL ?? 'https://zana.ajumalink.com';
    const socket = io(base, { transports: ['websocket'], auth: { token } });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('sos:alert', (p: any) => ref.current.onAlert(p));
    socket.on('sos:new', (p: any) => ref.current.onAlert(p));
    socket.on('sos:status', () => ref.current.onStatus());
    socket.on('safety:notification', () => ref.current.onNotification?.());
    // Polling is only a safety net for a dropped socket.
    const poll = setInterval(() => ref.current.onFallbackPoll(), 15000);
    return () => { clearInterval(poll); socket.removeAllListeners(); socket.disconnect(); };
  }, [enabled]);

  return { connected };
}
