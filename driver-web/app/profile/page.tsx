'use client';

import { useEffect, useState } from 'react';
import ThemePicker from '../../components/ThemePicker';
import LanguageSelector from '../../components/LanguageSelector';
import SupportLink from '../../components/SupportLink';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Star, Car, Truck, TrendingUp, Calendar, AlertTriangle, CheckCircle, LogOut } from 'lucide-react';
import { api, clearToken } from '../../lib/api/client';
import { goOffline } from '../../lib/api/driver';
import { useLang } from '../../lib/LangContext';
import { fetchMyDriverProfile, fetchTrafficSharing, saveTrafficSharing } from '../../lib/api/driver';
import { getStoredLang, tt } from '../../lib/lang';

type DriverStats = {
  rating: number; totalTrips: number; totalDeliveries: number;
  memberSince: string; walletBalance: number;
  recentRatings: { score: number; comment?: string; rater: { firstName: string } }[];
};

type Debt = { totalDebt: number; debtCount: number };

export default function DriverProfilePage() {
  const router = useRouter();
  const { dt } = useLang();
  const [stats, setStats] = useState<DriverStats | null>(null);
  const [debt, setDebt] = useState<Debt | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [sharing, setSharing] = useState<boolean | null>(null);
  const uiLang = getStoredLang();
  useEffect(() => { fetchTrafficSharing().then((s) => setSharing(s.enabled)).catch(() => {}); }, []);
  const toggleSharing = async () => {
    if (sharing == null) return;
    const next = !sharing;
    setSharing(next);
    try { await saveTrafficSharing(next); } catch { setSharing(!next); }
  };

  useEffect(() => {
    fetchMyDriverProfile().then(async p => {
      setProfile(p);
      // Fetch stats and debt independently so one failure doesn't block the other
      api.get<DriverStats>(`/ratings/driver/${p.id}/stats`)
        .then(setStats)
        .catch(() => {
          // Show profile data even if ratings endpoint fails
          setStats({
            rating: p.rating ?? 0,
            totalTrips: 0,
            totalDeliveries: 0,
            memberSince: new Date().toISOString(),
            walletBalance: 0,
            recentRatings: [],
          });
        });
      api.get<Debt>(`/driver/debt`)
        .then(setDebt)
        .catch(() => setDebt({ totalDebt: 0, debtCount: 0 }));
    }).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-gray-50 pb-8">
      <div className="px-4 pt-4">
        <SupportLink className="mb-3" />
        {sharing != null && (
          <div className="mb-3 flex items-start gap-3 rounded-2xl bg-white px-4 py-3.5 shadow-sm">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-gray-900">{tt('Share anonymous road speed', uiLang)}</p>
              <p className="mt-1 text-xs leading-relaxed text-gray-500">{tt('On: Zana uses your speed on roads to show traffic, without your name or trips. Off: nothing is used.', uiLang)}</p>
            </div>
            <button type="button" role="switch" aria-checked={sharing} onClick={toggleSharing}
              className={`relative mt-1 h-7 w-12 shrink-0 rounded-full transition-colors ${sharing ? 'bg-zana-primary' : 'bg-gray-300'}`}>
              <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${sharing ? 'left-[22px]' : 'left-0.5'}`} />
            </button>
          </div>
        )}
        <button
          onClick={() => router.push('/documents')}
          className="w-full flex items-center justify-between bg-white rounded-2xl px-4 py-3.5 shadow-sm"
        >
          <span className="text-sm font-bold text-gray-900">{dt('Your documents')}</span>
          <span className="text-xs font-bold text-zana-primary">{dt('Manage')}</span>
        </button>
      </div>

      <div className="bg-zana-primary-dark px-4 pt-12 pb-6">
        <button onClick={() => router.back()} className="text-white/70 text-sm mb-4">{dt('← Back')}</button>
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-white/15 flex items-center justify-center">
            <Car size={28} className="text-white" />
          </div>
          <div>
            <p className="text-white font-bold text-xl">{profile?.user?.firstName ?? '—'} {profile?.user?.lastName ?? ''}</p>
            <p className="text-white/60 text-sm">{profile?.vehicle} · {profile?.plate}</p>
            <div className="flex items-center gap-1 mt-1">
              <Star size={14} className="text-zana-secondary fill-zana-secondary" />
              <span className="text-white font-semibold">{profile?.rating?.toFixed(1) ?? '0.0'}</span>
              <span className="text-white/50 text-xs">{dt('rating')}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4">
        <button onClick={() => router.push('/change-password')} className="w-full rounded-2xl bg-white px-4 py-3.5 text-left shadow-sm"><span className="block text-sm font-bold text-gray-900">Change password</span><span className="mt-1 block text-xs text-gray-500">Update your account sign-in password</span></button>
        <button
          onClick={() => router.push('/profile/safety')}
          className="w-full flex items-center justify-between bg-white rounded-2xl px-4 py-3.5 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-red-50 flex items-center justify-center"><AlertTriangle size={17} className="text-red-500" /></div>
            <div className="text-left"><p className="text-sm font-bold text-gray-900">{dt('Safety & Emergency Contact')}</p><p className="text-xs text-gray-500">{dt('Manage who receives your SOS alert')}</p></div>
          </div>
          <span className="text-xs font-bold text-zana-primary">{dt('Manage')}</span>
        </button>
        {/* Commission debt warning */}
        {debt && debt.totalDebt > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
            <AlertTriangle size={18} className="text-amber-600 mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold text-amber-800 text-sm">{dt('Outstanding commission debt')}</p>
              <p className="text-xs text-amber-600 mt-0.5">
                {dt('You owe')} <strong>{debt.totalDebt.toLocaleString()} RWF</strong> {dt('in commission from')} {debt.debtCount} {dt(debt.debtCount > 1 ? 'cash trips' : 'cash trip')}. {dt('This will be deducted from your next wallet earning.')}
              </p>
              <p className="text-xs text-amber-500 mt-1">{dt('💡 Tip: Keep at least 5,000 RWF in your wallet to avoid debt.')}</p>
            </div>
          </div>
        )}

        {debt && debt.totalDebt === 0 && (
          <div className="bg-green-50 border border-green-100 rounded-2xl p-3 flex items-center gap-2">
            <CheckCircle size={16} className="text-green-600" />
            <p className="text-sm text-green-700 font-semibold">{dt("No outstanding debt — you're all clear!")}</p>
          </div>
        )}

        {/* Stats grid */}
        <div className="grid grid-cols-2 gap-3">
          {[
            { icon: Car, label: dt('Total rides'), value: stats?.totalTrips ?? '…', color: 'text-zana-primary' },
            { icon: Truck, label: dt('Deliveries'), value: stats?.totalDeliveries ?? '…', color: 'text-amber-500' },
            { icon: Star, label: dt('Rating'), value: stats ? `${stats.rating.toFixed(1)} ⭐` : '…', color: 'text-yellow-500' },
            { icon: Calendar, label: dt('Member since'), value: stats ? new Date(stats.memberSince).toLocaleDateString('en', { month: 'short', year: 'numeric' }) : '…', color: 'text-blue-500' },
          ].map(({ icon: Icon, label, value, color }) => (
            <div key={label} className="bg-white rounded-xl p-4 shadow-sm">
              <Icon size={16} className={`${color} mb-2`} />
              <p className="text-lg font-bold text-gray-900">{value}</p>
              <p className="text-xs text-gray-500">{label}</p>
            </div>
          ))}
        </div>

        {/* Approval status */}
        {profile?.approvalStatus && profile.approvalStatus !== 'APPROVED' && (
          <div className={`rounded-2xl p-4 ${profile.approvalStatus === 'REJECTED' ? 'bg-red-50 border border-red-100' : 'bg-amber-50 border border-amber-100'}`}>
            <p className="font-semibold text-sm mb-1">
              {profile.approvalStatus === 'REJECTED' ? dt('❌ Account rejected') : dt('⏳ Pending approval')}
            </p>
            {profile.rejectionReason && (
              <p className="text-xs text-gray-600">{dt('Reason')}: <strong>{profile.rejectionReason}</strong></p>
            )}
            {profile.approvalStatus === 'REJECTED' && (
              <p className="text-xs text-gray-500 mt-1">{dt('Please contact support@zana.rw to appeal.')}</p>
            )}
          </div>
        )}

        {/* Recent ratings */}
        {stats?.recentRatings && stats.recentRatings.length > 0 && (
          <div className="bg-white rounded-2xl p-4 shadow-sm">
            <p className="font-semibold text-gray-900 text-sm mb-3">{dt('Recent ratings from passengers')}</p>
            <div className="space-y-3">
              {stats.recentRatings.map((r, i) => (
                <div key={i} className="flex items-start gap-2">
                  <div className="flex shrink-0">
                    {[1,2,3,4,5].map(s => (
                      <Star key={s} size={12} className={s <= r.score ? 'text-zana-secondary fill-zana-secondary' : 'text-gray-200'} />
                    ))}
                  </div>
                  <div className="flex-1">
                    {r.comment && <p className="text-xs text-gray-600">"{r.comment}"</p>}
                    <p className="text-[10px] text-gray-400">{r.rater.firstName}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl p-4 shadow-sm mb-4">
          <ThemePicker />
        </div>

        <div className="bg-white rounded-2xl p-4 shadow-sm mb-4">
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">{dt('Language')}</p>
          <LanguageSelector variant="light" />
        </div>

        <button
          onClick={async () => {
            // Was only ever clearing the local token — the backend never
            // learned the driver had logged out at all, so its own
            // record of their online status just sat wherever it last
            // was. A driver could log back in later and see themselves
            // as "online" simply because nothing had ever told the
            // server otherwise — and worse, could still be matched to a
            // real ride or delivery while logged out, with no way to see
            // or respond to it. Never let a failed request here trap
            // someone unable to log out, though — this always proceeds.
            await goOffline().catch(() => {});
            clearToken();
            router.replace('/login');
          }}
          className="w-full flex items-center justify-center gap-2 bg-white rounded-2xl shadow-sm px-4 py-3.5 text-red-600 font-semibold text-sm"
        >
          <LogOut size={16} />
          {dt('Log out')}
        </button>
      </div>
    </div>
  );
}
