'use client';

import { useEffect, useState } from 'react';
import { getOnboardingChecklist, uploadOnboardingFile, resendAssistedCredentials, OnboardingChecklist, OnboardingItem, OnboardingKind } from '../lib/api/admin';
import { fetchBlobUrl } from '../lib/api/client';

const tone: Record<string, string> = { MISSING: 'bg-slate-100 text-slate-500', UPLOADED: 'bg-blue-100 text-blue-700', VERIFIED: 'bg-emerald-100 text-emerald-700', REJECTED: 'bg-red-100 text-red-700' };

const readFile = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('Could not read that file.'));
  reader.readAsDataURL(file);
});

// Phone camera photos are far bigger than a document needs: shrink to 1600px before sending.
async function prepare(file: File): Promise<string> {
  if (file.type === 'application/pdf') {
    if (file.size > 5 * 1024 * 1024) throw new Error('The PDF must be under 5 MB.');
    return readFile(file);
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('That photo format could not be opened. Use JPG or PNG.'));
      el.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

export default function OnboardingUploads({ kind, userId }: { kind: OnboardingKind; userId: string }) {
  const [list, setList] = useState<OnboardingChecklist | null>(null);
  const [expiry, setExpiry] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ emailSent: boolean; message: string } | null>(null);

  useEffect(() => {
    getOnboardingChecklist(kind, userId).then(setList).catch((e: any) => setError(e?.message || 'Could not load this account.'));
  }, [kind, userId]);

  const upload = async (item: OnboardingItem, file?: File) => {
    if (!file) return;
    const expiresAt = expiry[item.key] || item.expiresAt?.slice(0, 10) || '';
    if (item.needsExpiry && !expiresAt) { setError(`Enter the expiry date for ${item.label} first.`); return; }
    setBusy(item.key); setError('');
    try { setList(await uploadOnboardingFile(kind, userId, { label: item.key, imageBase64: await prepare(file), expiresAt: expiresAt || undefined })); }
    catch (e: any) { setError(e?.message || 'Upload failed.'); }
    finally { setBusy(''); }
  };

  const view = async (item: OnboardingItem) => {
    try { window.open(await fetchBlobUrl(`/admin/onboarding/merchant/${encodeURIComponent(userId)}/file/${item.key}`), '_blank'); }
    catch (e: any) { setError(e?.message || 'Could not open the file.'); }
  };

  const sendEmail = async () => {
    setBusy('email'); setError('');
    try { setSent(await resendAssistedCredentials(userId)); }
    catch (e: any) { setError(e?.message || 'Could not send the login email.'); }
    finally { setBusy(''); }
  };

  if (!list) return <p className="text-sm text-slate-500">{error || 'Loading…'}</p>;
  const done = list.items.filter(i => i.status === 'UPLOADED' || i.status === 'VERIFIED').length;

  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <h1 className="text-xl font-bold text-slate-900">{list.name}</h1>
    <p className="text-sm text-slate-500">{list.email} · {list.phone}</p>
    <p className="mt-3 text-sm font-bold text-slate-800">Documents and photos: {done} of {list.items.length}</p>
    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-[#00A082]" style={{ width: `${list.items.length ? done / list.items.length * 100 : 0}%` }} /></div>
    <p className="mt-2 text-xs text-slate-500">Each upload is saved at once, so you can stop and continue later. Review and approval happen on the {kind === 'driver' ? 'Drivers' : 'Merchants'} page.</p>
    {list.locked && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">This account is approved. Changes are made from their own app.</p>}
    {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <ul className="mt-4 divide-y divide-slate-100">{list.items.map(item => <li key={item.key} className="flex flex-wrap items-center gap-2 py-3">
      <span className="min-w-40 flex-1 text-sm font-semibold text-slate-800">{item.label}</span>
      <span className={`rounded-full px-2 py-1 text-[11px] font-bold ${tone[item.status]}`}>{item.status}</span>
      {item.viewable && <button onClick={() => view(item)} className="text-xs font-bold text-[#00806A]">View</button>}
      {item.needsExpiry && <label className="text-xs text-slate-500">Expires <input type="date" disabled={list.locked} value={expiry[item.key] ?? item.expiresAt?.slice(0, 10) ?? ''} onChange={e => setExpiry(v => ({ ...v, [item.key]: e.target.value }))} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-800" /></label>}
      <label className={`cursor-pointer rounded-lg bg-[#00A082] px-3 py-2 text-xs font-bold text-white ${list.locked || busy ? 'pointer-events-none opacity-40' : ''}`}>
        {busy === item.key ? 'Uploading…' : item.status === 'MISSING' ? 'Add photo' : 'Replace'}
        <input type="file" className="sr-only" accept={item.key === 'certificate' ? 'image/*,application/pdf' : 'image/*'} disabled={list.locked || Boolean(busy)} onChange={e => { upload(item, e.target.files?.[0]); e.target.value = ''; }} />
      </label>
    </li>)}</ul>
    <div className="mt-4 rounded-xl bg-slate-50 p-4">
      <p className="text-xs leading-5 text-slate-600">The email has the sign-in link, a temporary password they must change, and the list of anything still missing, in Kinyarwanda and English. Sending again replaces the old password.</p>
      {sent && <p role="status" className={`mt-2 text-sm font-semibold ${sent.emailSent ? 'text-emerald-700' : 'text-amber-800'}`}>{sent.message}</p>}
      <button onClick={sendEmail} disabled={Boolean(busy)} className="mt-3 w-full rounded-xl bg-[#00A082] px-5 py-3 text-sm font-bold text-white disabled:opacity-40">{busy === 'email' ? 'Sending…' : sent ? 'Send again with a new password' : 'Send login email'}</button>
    </div>
  </section>;
}
