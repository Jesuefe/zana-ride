'use client';

import { useEffect, useState } from 'react';
import { getToken } from '../lib/api/client';

const API_BASE_URL = 'https://zana.ajumalink.com/api/v1';

// Shows a private photo. Token links load directly; API paths are fetched with the merchant's login.
export default function PlaceImage({ src, alt, className }: { src?: string | null; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(src && src.startsWith('http') ? src : null);
  useEffect(() => {
    if (!src) { setUrl(null); return; }
    if (src.startsWith('http')) { setUrl(src); return; }
    let obj: string | null = null; let off = false;
    const token = getToken();
    fetch(`${API_BASE_URL}${src}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => { obj = URL.createObjectURL(b); if (!off) setUrl(obj); })
      .catch(() => { if (!off) setUrl(null); });
    return () => { off = true; if (obj) URL.revokeObjectURL(obj); };
  }, [src]);
  if (!url) return <div className={'flex items-center justify-center bg-gray-100 text-[10px] text-gray-400 ' + (className || '')}>Processing…</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} className={'object-cover ' + (className || '')} />;
}
