'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Gift, Loader2 } from 'lucide-react';
import { api } from '../../lib/api/client';
import { useLang } from '../../lib/LangContext';

type Me = { code: string; rewardPoints: number; rewardRwf: number; invited: number; rewarded: number; pending: number; usedACode: boolean };

export default function InvitePage() {
  const { t } = useLang();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [friendCode, setFriendCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const load = () => api.get<Me>('/referrals/me').then(setMe).catch(() => {});
  useEffect(() => { load(); }, []);

  const text = me ? `${t('Join me on Zana! Use my invite code')} ${me.code} ${t('and we both get')} ${me.rewardPoints} ${t('Zana Points after your first order.')} ${typeof window !== 'undefined' ? window.location.origin : ''}` : '';
  const share = async () => {
    if (!me) return;
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch { /* fall through to WhatsApp */ }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };
  const copy = async () => { if (!me) return; try { await navigator.clipboard.writeText(me.code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } };
  const apply = async () => {
    setBusy(true); setMsg('');
    try { const r = await api.post<{ message: string }>('/referrals/apply', { code: friendCode }); setMsg(`✅ ${r.message}`); setFriendCode(''); load(); }
    catch (e: any) { setMsg(e.message ?? t('Could not use that code')); }
    finally { setBusy(false); }
  };

  return (
    <div className="p-4 pb-8">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => router.back()} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center"><ArrowLeft size={16} /></button>
        <h1 className="text-lg font-bold text-gray-900">{t('Invite a friend')}</h1>
      </div>
      <div className="bg-gradient-to-br from-zana-primary to-zana-primary-dark rounded-2xl p-5 text-white mb-5">
        <div className="flex items-center gap-2 mb-1"><Gift size={18} className="text-zana-secondary" /><p className="text-white/70 text-sm">{t('Your invite code')}</p></div>
        <p className="text-3xl font-bold tracking-wider">{me?.code ?? '…'}</p>
        <p className="text-white/70 text-xs mt-2">{me ? `${t('You and your friend each get')} ${me.rewardPoints} ${t('Zana Points')} (${me.rewardRwf.toLocaleString()} RWF) ${t('after their first completed order.')}` : ''}</p>
        <div className="flex gap-2 mt-4">
          <button onClick={share} disabled={!me} className="flex-1 bg-white text-zana-primary font-semibold py-2.5 rounded-xl text-sm disabled:opacity-40">{t('Share')}</button>
          <button onClick={copy} disabled={!me} className="flex-1 bg-white/15 text-white font-semibold py-2.5 rounded-xl text-sm disabled:opacity-40">{copied ? t('Copied') : t('Copy code')}</button>
        </div>
      </div>
      <div className="bg-white rounded-2xl p-4 shadow-sm mb-4 grid grid-cols-3 text-center">
        {[[me?.invited ?? 0, 'Invited'], [me?.pending ?? 0, 'Waiting for first order'], [me?.rewarded ?? 0, 'Rewarded']].map(([n, l]) => (
          <div key={String(l)}><p className="text-xl font-bold text-gray-900">{n}</p><p className="text-[11px] text-gray-400">{t(String(l))}</p></div>
        ))}
      </div>
      {me && !me.usedACode && (
        <div className="bg-white rounded-2xl p-4 shadow-sm">
          <p className="font-semibold text-gray-900 mb-1 text-sm">{t('Got a code from a friend?')}</p>
          <p className="text-xs text-gray-400 mb-3">{t('Enter it before your first order. It works for new customers only.')}</p>
          <div className="flex gap-2">
            <input value={friendCode} onChange={e => setFriendCode(e.target.value.toUpperCase())} placeholder="ZANA-XXXXXX" className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none" />
            <button onClick={apply} disabled={busy || !friendCode} className="bg-zana-primary text-white font-semibold px-4 rounded-xl text-sm disabled:opacity-40 flex items-center gap-1">{busy ? <Loader2 size={13} className="animate-spin" /> : null}{t('Use code')}</button>
          </div>
          {msg && <p className="text-xs mt-2 text-gray-600">{msg}</p>}
        </div>
      )}
      {me?.usedACode && <p className="text-xs text-gray-400 text-center">{t('You already used a friend’s code.')}</p>}
    </div>
  );
}
