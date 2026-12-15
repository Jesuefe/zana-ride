'use client';

import { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { fetchBlobUrl } from '../lib/api/client';

// Shows a stored document. Public links load directly; private ones ("private:...")
// are fetched with the admin's login. Clicking opens the full-size file.
export default function SecureImage({ docId, fileUrl, alt, className }: { docId: string; fileUrl?: string | null; alt: string; className?: string }) {
  const isPrivate = !!fileUrl && fileUrl.startsWith('private:');
  const [src, setSrc] = useState<string | null>(isPrivate ? null : fileUrl || null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (!isPrivate) { setSrc(fileUrl || null); return; }
    let url: string | null = null; let cancelled = false;
    fetchBlobUrl(`/admin/drivers/documents/${docId}/file`).then(u => { url = u; if (!cancelled) setSrc(u); }).catch(e => { if (!cancelled) setFailed(e?.message || 'Could not open the file'); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [docId, fileUrl, isPrivate]);
  if (failed) return <div className={'flex items-center justify-center bg-rose-50 px-3 text-center text-[10px] font-bold text-rose-600 ' + (className || '')}>{failed}</div>;
  if (!src) return <div className={'flex items-center justify-center bg-slate-50 text-slate-300 ' + (className || '')}>{isPrivate ? <span className="text-[10px]">Opening…</span> : <FileText size={28} />}</div>;
  return <a href={src} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}><img src={src} alt={alt} className={'bg-slate-100 object-cover ' + (className || '')} /></a>;
}
