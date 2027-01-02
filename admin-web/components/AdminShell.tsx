'use client';

import { useEffect, useRef, useState } from 'react';
import { ZanaMark, ZanaWordmark } from './ZanaLogo';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { registerNativePush } from '../lib/nativePush';
import {
  LayoutDashboard, Users, Car, Store, Package, MapPin, UserCheck, TrendingUp, UserPlus, Tag,
  LogOut, Truck, ShieldCheck, DollarSign, ShoppingBag, Menu, X, Search, Send,
  Sun, Moon, Smartphone, Settings, Image as ImageIcon, ClipboardList, MessageCircle,
  ChevronRight, Bell, Command, Activity, HeartHandshake, CreditCard,
  Star, Zap, Building2, Inbox, Trophy, UserX, Ban, Plane, Clock } from 'lucide-react';
import { getToken, clearToken, api } from '../lib/api/client';
import { getActionCentre } from '../lib/api/admin';
import { useTheme } from '../lib/ThemeContext';

const SENIOR_NAV = [
  { label: 'Overview', href: '/dashboard', icon: LayoutDashboard, group: 'Workspace' },
  { label: 'Safety', href: '/dashboard/safety', icon: ShieldCheck, group: 'Workspace' },
  { label: 'Users', href: '/dashboard/users', icon: Users, group: 'People & partners' },
  { label: 'Business accounts', href: '/dashboard/business', icon: Building2, group: 'People & partners' },
  { label: 'Drivers', href: '/dashboard/drivers', icon: Car, group: 'People & partners' },
  { label: 'Driver Operations', href: '/dashboard/driver-operations', icon: ClipboardList, group: 'People & partners' },
  { label: 'Rider Applications', href: '/dashboard/rider-registrations', icon: ClipboardList, group: 'People & partners' },
  { label: 'Merchants', href: '/dashboard/merchants', icon: Store, group: 'People & partners' },
  { label: 'Merchant Places', href: '/dashboard/places', icon: Store, group: 'People & partners' },
  { label: 'Merchant Registrations', href: '/dashboard/merchant-registrations', icon: ClipboardList, group: 'People & partners' },
  { label: 'Food Delivery Partners', href: '/dashboard/food-partners', icon: Truck, group: 'People & partners' },
  { label: 'Assisted Onboarding', href: '/dashboard/onboarding', icon: UserPlus, group: 'People & partners' },
  { label: 'Orders', href: '/dashboard/orders', icon: ShoppingBag, group: 'Operations' },
  { label: 'Deliveries', href: '/dashboard/deliveries', icon: Truck, group: 'Operations' },
  { label: 'Rides', href: '/dashboard/rides', icon: TrendingUp, group: 'Operations' },
  { label: 'Ride Monitor', href: '/dashboard/ride-monitor', icon: Activity, group: 'Operations' },
  { label: 'Ride Dispatch', href: '/dashboard/ride-dispatch', icon: Send, group: 'Operations' },
  { label: 'Dispatch', href: '/dashboard/dispatch', icon: Send, group: 'Operations' },
  { label: 'Tracking', href: '/dashboard/tracking', icon: Search, group: 'Operations' },
  { label: 'Service Zones', href: '/dashboard/service-zones', icon: MapPin, group: 'Operations' },
  { label: 'Support', href: '/dashboard/support', icon: MessageCircle, group: 'Operations' },
  { label: 'Team requests', href: '/dashboard/requests', icon: Inbox, group: 'Operations' },
  { label: 'Staff performance', href: '/dashboard/performance', icon: Trophy, group: 'Operations' },
  { label: 'Customer retention', href: '/dashboard/retention', icon: HeartHandshake, group: 'Operations' },
  { label: 'Retention campaigns', href: '/dashboard/campaigns', icon: HeartHandshake, group: 'Operations' },
  { label: 'Invite-a-friend', href: '/dashboard/referrals', icon: HeartHandshake, group: 'Operations' },
  { label: 'Security centre', href: '/dashboard/security', icon: ShieldCheck, group: 'Operations' },
  { label: 'Account deletions', href: '/dashboard/account-deletions', icon: UserX, group: 'Operations' },
  { label: 'Cancellations', href: '/dashboard/cancellations', icon: Ban, group: 'Operations' },
  { label: 'Car rentals', href: '/dashboard/rentals', icon: Car, group: 'Operations' },
  { label: 'Airport rides', href: '/dashboard/airport', icon: Plane, group: 'Operations' },
  { label: 'Zana Maps', href: '/dashboard/maps', icon: MapPin, group: 'Operations' },
  { label: 'Rating Flags', href: '/dashboard/rating-flags', icon: Star, group: 'Operations' },
  { label: 'Surge Pricing', href: '/dashboard/surge', icon: Zap, group: 'Operations' },
  { label: 'Packaging', href: '/dashboard/packaging', icon: Package, group: 'Operations' },
  { label: 'Promo Codes', href: '/dashboard/promotions', icon: Tag, group: 'Commerce' },
  { label: 'Zana Points', href: '/dashboard/points', icon: Star, group: 'Commerce' },
  { label: 'Combo Promotions', href: '/dashboard/merchant-promotions', icon: Tag, group: 'Commerce' },
  { label: 'Markets', href: '/dashboard/markets', icon: MapPin, group: 'Commerce' },
  { label: 'Media Library', href: '/dashboard/media', icon: ImageIcon, group: 'Commerce' },
  { label: 'Financial Overview', href: '/dashboard/finance-flow', icon: DollarSign, group: 'Finance & system' },
  { label: 'Cash & Withdrawal Controls', href: '/dashboard/cash-controls', icon: ShieldCheck, group: 'Finance & system' },
  { label: 'Top-up Refunds', href: '/dashboard/topup-refunds', icon: DollarSign, group: 'Finance & system' },
  { label: 'Tips', href: '/dashboard/tips', icon: HeartHandshake, group: 'Finance & system' },
  { label: 'Financial', href: '/dashboard/financial', icon: DollarSign, group: 'Finance & system' },
  { label: 'Zana Impact Funds', href: '/dashboard/impact-funds', icon: HeartHandshake, group: 'Finance & system' },
  { label: 'Reconciliation', href: '/dashboard/financial/reconciliation', icon: Activity, group: 'Finance & system' },
  { label: 'Expenses', href: '/dashboard/expenses', icon: DollarSign, group: 'Finance & system' },
  { label: 'Staff & Payroll', href: '/dashboard/staff', icon: Users, group: 'Finance & system' },
  { label: 'People', href: '/dashboard/people', icon: Users, group: 'Finance & system' },
  { label: 'Calls', href: '/dashboard/calls', icon: Activity, group: 'Workspace' },
  { label: 'Attendance', href: '/dashboard/attendance', icon: Clock, group: 'Workspace' },
  { label: 'Alerts', href: '/dashboard/alerts', icon: Bell, group: 'Workspace' },
  { label: 'Finance Controls', href: '/dashboard/finance-controls', icon: ClipboardList, group: 'Finance & system' },
  { label: 'Security', href: '/dashboard/security', icon: ShieldCheck, group: 'Finance & system' },
  { label: 'System Health', href: '/dashboard/system-health', icon: Activity, group: 'Finance & system' },
  { label: 'App Releases', href: '/dashboard/app-releases', icon: Activity, group: 'Finance & system' },
  { label: 'Test Accounts', href: '/dashboard/test-accounts', icon: Users, group: 'Finance & system' },
  { label: 'Merchant Invites', href: '/dashboard/invites', icon: ShieldCheck, group: 'Finance & system' },
  { label: 'Eversend Setup', href: '/dashboard/eversend', icon: CreditCard, group: 'Finance & system' },
  { label: 'Settings', href: '/dashboard/settings', icon: Settings, group: 'Finance & system' },
];

const FINANCE_NAV = [...SENIOR_NAV.filter(item => ['Financial Overview', 'Cash & Withdrawal Controls', 'Financial', 'Zana Impact Funds', 'Reconciliation', 'Expenses', 'Finance Controls', 'People', 'Calls', 'Attendance', 'Alerts'].includes(item.label)), { label: 'My performance', href: '/dashboard/my-performance', icon: Trophy, group: 'Operations' }];

const ALL_WORKER_NAV = [
  { label: 'Calls', href: '/dashboard/calls', icon: Activity, group: 'Work queue' },
  { label: 'Attendance', href: '/dashboard/attendance', icon: Clock, group: 'Work queue' },
  { label: 'Alerts', href: '/dashboard/alerts', icon: Bell, group: 'Work queue' },
  { label: 'People', href: '/dashboard/people', icon: Users, group: 'Work queue' },
  { label: 'Safety', href: '/dashboard/safety', icon: ShieldCheck, group: 'Work queue' },
  { label: 'Assisted Onboarding', href: '/dashboard/onboarding', icon: UserPlus, group: 'Work queue' },
  { label: 'Pending Drivers', href: '/dashboard/drivers', icon: Car, group: 'Work queue' },
  { label: 'Driver Operations', href: '/dashboard/driver-operations', icon: ClipboardList, group: 'Work queue' },
  { label: 'Pending Products', href: '/dashboard/products', icon: Package, group: 'Work queue' },
  { label: 'Orders', href: '/dashboard/orders', icon: ShoppingBag, group: 'Operations' },
  { label: 'Merchants', href: '/dashboard/merchants', icon: Store, group: 'Operations' },
  { label: 'Merchant Places', href: '/dashboard/places', icon: Store, group: 'Operations' },
  { label: 'Packaging', href: '/dashboard/packaging', icon: Package, group: 'Operations' },
  { label: 'Support', href: '/dashboard/support', icon: MessageCircle, group: 'Operations' },
  { label: 'Team requests', href: '/dashboard/requests', icon: Inbox, group: 'Operations' },
  { label: 'My performance', href: '/dashboard/my-performance', icon: Trophy, group: 'Operations' },
  { label: 'Account deletions', href: '/dashboard/account-deletions', icon: UserX, group: 'Operations' },
  { label: 'Cancellations', href: '/dashboard/cancellations', icon: Ban, group: 'Operations' },
  { label: 'Car rentals', href: '/dashboard/rentals', icon: Car, group: 'Operations' },
  { label: 'Airport rides', href: '/dashboard/airport', icon: Plane, group: 'Operations' },
  { label: 'Ride Dispatch', href: '/dashboard/ride-dispatch', icon: Send, group: 'Operations' },
  { label: 'Dispatch', href: '/dashboard/dispatch', icon: Send, group: 'Operations' },
  { label: 'Tracking', href: '/dashboard/tracking', icon: Search, group: 'Operations' },
  { label: 'Active Deliveries', href: '/dashboard/deliveries', icon: Truck, group: 'Operations' },
];

// Each staff type sees only the pages its job needs, and those match what the API lets it call.
const STAFF_PAGES: Record<string, string[]> = {
  OPERATIONS: ['Team requests', 'My performance', 'Account deletions', 'Cancellations', 'Car rentals', 'Airport rides', 'Orders', 'Merchants', 'Dispatch', 'Ride Dispatch', 'Tracking', 'Active Deliveries'],
  DRIVER_OPERATIONS: ['Team requests', 'My performance', 'Assisted Onboarding', 'Pending Drivers', 'Driver Operations', 'Tracking', 'Active Deliveries'],
  MARKET_OPERATIONS: ['Team requests', 'My performance', 'Orders', 'Merchants', 'Tracking', 'Active Deliveries'],
  MERCHANT_OPERATIONS: ['Team requests', 'My performance', 'Assisted Onboarding', 'Pending Products', 'Orders', 'Merchants', 'Packaging'],
  CUSTOMER_SUPPORT: ['Team requests', 'My performance', 'Account deletions', 'Cancellations', 'Support', 'Orders', 'Merchants'],
  HR: ['Team requests', 'My performance'],
};
const staffNav = (accessRoles: string[], safety: boolean) => {
  const pages = Array.from(new Set(['People', 'Calls', 'Attendance', 'Alerts', ...accessRoles.flatMap(r => STAFF_PAGES[r] ?? (r === 'FINANCE' ? [] : STAFF_PAGES.OPERATIONS))]));
  return ALL_WORKER_NAV.filter(item => pages.includes(item.label) || (safety && item.label === 'Safety'));
};

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [mode, setMode] = useState<'senior' | 'worker'>('senior');
  const [staffAccessRole, setStaffAccessRole] = useState('');
  const [staffRoles, setStaffRoles] = useState<string[]>([]);
  const [isSafetyStaff, setIsSafetyStaff] = useState(false);
  const { choice, setChoice } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [supportWaiting, setSupportWaiting] = useState(0);
  const [requestBadge, setRequestBadge] = useState(0);
  const [deletionBadge, setDeletionBadge] = useState(0);
  const lastRequestAlert = useRef<number | null>(null);
  const [storageOff, setStorageOff] = useState(false);
  const [queue, setQueue] = useState<Record<string, number>>({});
  const [keyDue, setKeyDue] = useState<{ status: string; days: number | null } | null>(null);

  // Remind the founder from any admin page when the Eversend keys are due for rotation (other admins get a 403 and see nothing).
  useEffect(() => { void registerNativePush(); }, []);
  useEffect(() => {
    if (!getToken()) return;
    api.get<{ rotationStatus: string; daysSinceRotation: number | null }>('/admin/settings/payments/eversend')
      .then(r => setKeyDue(r.rotationStatus === 'DUE_SOON' || r.rotationStatus === 'OVERDUE' || r.rotationStatus === 'REVOKED' ? { status: r.rotationStatus, days: r.daysSinceRotation } : null))
      .catch(() => {});
  }, [pathname]);

  // Without file storage no photo or document can be saved, so say so on every page.
  useEffect(() => {
    if (!getToken()) return;
    api.get<{ configured: boolean }>('/admin/storage/status').then(r => setStorageOff(!r.configured)).catch(() => {});
  }, [pathname]);

  // So a waiting merchant, driver or customer is noticed from any admin page.
  useEffect(() => {
    if (!getToken()) return;
    const check = () => api.get<{ count: number }>('/admin/support/chats/unread-count').then(r => setSupportWaiting(r.count)).catch(() => {});
    check();
    const t = setInterval(check, 20000);
    return () => clearInterval(t);
  }, [pathname]);

  // Staff time on the job: report activity every 30 s while the tab is visible and the person was active in the last 5 minutes; sign out after 30 idle minutes.
  const [noticeOpen, setNoticeOpen] = useState(false);
  useEffect(() => {
    if (mode !== 'worker' || !getToken()) return;
    api.get<{ seen: boolean }>('/admin/performance/notice').then(r => setNoticeOpen(!r.seen)).catch(() => {});
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'];
    events.forEach(e => window.addEventListener(e, touch, { passive: true }));
    const t = setInterval(() => {
      const idle = Date.now() - last;
      if (idle > 30 * 60_000) { api.post('/admin/performance/session-end', { reason: 'IDLE' }).catch(() => {}); clearToken(); router.replace('/login'); return; }
      if (document.visibilityState === 'visible' && idle < 5 * 60_000) api.post('/admin/performance/heartbeat', {}).catch(() => {});
    }, 30_000);
    if (document.visibilityState === 'visible') api.post('/admin/performance/heartbeat', {}).catch(() => {});
    return () => { clearInterval(t); events.forEach(e => window.removeEventListener(e, touch)); };
  }, [mode, router]);

  // Team requests: a small beep when something new needs this person, plus a sidebar badge.
  useEffect(() => {
    if (!getToken()) return;
    const beep = () => {
      try {
        if (localStorage.getItem('zana-requests-mute') === '1') return;
        const c = new AudioContext(); const o = c.createOscillator(); const g = c.createGain();
        o.connect(g); g.connect(c.destination); o.frequency.value = 660;
        g.gain.setValueAtTime(0.15, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.25);
        o.start(); o.stop(c.currentTime + 0.25);
      } catch { /* sound may be blocked until the page is clicked */ }
    };
    const check = () => api.get<{ waiting: number; answered: number; badge: number }>('/admin/team-requests/counts').then(r => {
      const fresh = r.waiting + r.answered;
      if (lastRequestAlert.current !== null && fresh > lastRequestAlert.current) beep();
      lastRequestAlert.current = fresh; setRequestBadge(r.badge);
    }).catch(() => {});
    check();
    const t = setInterval(check, 15000);
    return () => clearInterval(t);
  }, []);

  // Open account-deletion requests waiting for Operations.
  useEffect(() => {
    if (!getToken()) return;
    const check = () => api.get<{ count: number }>('/admin/deletion-requests/count').then(r => setDeletionBadge(r.count)).catch(() => {});
    check();
    const t = setInterval(check, 30000);
    return () => clearInterval(t);
  }, [pathname]);

  // Counts of work waiting on each page, shown as badges in the sidebar.
  useEffect(() => {
    if (!getToken()) return;
    const load = () => getActionCentre().then(r => { const m: Record<string, number> = {}; r.groups.forEach(g => g.items.forEach(i => { m[i.href] = (m[i.href] || 0) + i.count; })); setQueue(m); }).catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) { router.replace('/login'); return; }
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      const role = payload?.role;
      if (role === 'STAFF') {
        setMode('worker');
        api.get<any>('/admin/me').then(me => {
          const accessRole = me?.accessRole || 'OPERATIONS';
          setStaffAccessRole(accessRole);
          const roles: string[] = Array.isArray(me?.accessRoles) && me.accessRoles.length ? me.accessRoles : [accessRole];
          setStaffRoles(roles);
          // The Safety page opens only for people added to a response team.
          api.get<any>('/safety/me').then(() => setIsSafetyStaff(true)).catch(() => setIsSafetyStaff(false));
          if (roles.length === 1 && accessRole === 'FINANCE') {
            const financePaths = ['/dashboard/financial', '/dashboard/impact-funds', '/dashboard/expenses', '/dashboard/finance-controls'];
            if (pathname === '/dashboard' || !financePaths.some(path => pathname === path || pathname.startsWith(path + '/'))) router.replace('/dashboard/financial');
          } else {
            const adminOnly = ['/dashboard/impact-funds', '/dashboard/financial', '/dashboard/staff', '/dashboard/expenses', '/dashboard/settings', '/dashboard/app-releases', '/dashboard/finance-controls', '/dashboard/test-accounts', '/dashboard/invites', '/dashboard/service-zones', '/dashboard/security'];
            if (adminOnly.some(path => pathname === path || pathname.startsWith(path + '/'))) router.replace('/dashboard');
            // Any page outside this staff type's menu sends them back to the start page.
            const allowed = ['/dashboard', '/dashboard/safety', '/dashboard/my-performance', '/dashboard/people', '/dashboard/calls', '/dashboard/attendance', '/dashboard/alerts', ...ALL_WORKER_NAV.filter(i => roles.flatMap(r => STAFF_PAGES[r] ?? []).includes(i.label)).map(i => i.href), ...(roles.includes('FINANCE') ? FINANCE_NAV.map(i => i.href) : [])];
            if (pathname !== '/dashboard' && !allowed.some(path => pathname === path || pathname.startsWith(path + '/'))) router.replace('/dashboard');
          }
        }).catch(() => router.replace('/dashboard'));
      } else if (role === 'ADMIN') {
        setMode('senior');
      } else {
        clearToken();
        router.replace('/login');
      }
    } catch {
      clearToken();
      router.replace('/login');
    }
  }, [router, pathname]);

  const heldRoles = staffRoles.length ? staffRoles : [staffAccessRole || 'OPERATIONS'];
  const nav = mode === 'senior' ? SENIOR_NAV : heldRoles.length === 1 && heldRoles[0] === 'FINANCE' ? FINANCE_NAV : [...(heldRoles.includes('FINANCE') ? FINANCE_NAV : []), ...staffNav(heldRoles.filter(r => r !== 'FINANCE'), isSafetyStaff)];
  const activeItem = nav.find(item => pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href + '/'))) || nav.find(item => item.href === pathname);
  const pageTitle = pathname === '/dashboard' ? 'Overview' : (activeItem?.label || pathname.split('/').filter(Boolean).pop()?.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) || 'Workspace');
  const handleLogout = () => { if (mode === 'worker') api.post('/admin/performance/session-end', { reason: 'LOGOUT' }).catch(() => {}); clearToken(); router.push('/login'); };
  const groupedNav = nav.reduce<Record<string, typeof nav>>((acc, item) => {
    (acc[item.group] ||= []).push(item);
    return acc;
  }, {});

  // A plain render helper, NOT a component: a component defined inside another one gets a new identity on every
  // render, which rebuilt the sidebar and sent its scroll position back to the top on each click or refresh.
  const renderSidebar = () => (
    <>
      <div className="px-5 pt-6 pb-5">
        <Link href="/dashboard" className="flex items-center gap-2.5 mb-5">
          <ZanaMark size={35} />
          <div className="min-w-0"><div className="flex items-center gap-2"><ZanaWordmark size={17} color="#FFFFFF" /><span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white/70">Admin</span></div><p className="mt-1 text-[10px] tracking-[.16em] uppercase text-white/40">Move Kigali</p></div>
        </Link>
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5">
          <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50"/><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400"/></span>
          <div><p className="text-[10px] font-bold uppercase tracking-[.13em] text-white/80">{mode === 'senior' ? 'Control center' : 'Staff workspace'}</p><p className="mt-0.5 text-[10px] text-white/40">Operations console</p></div>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {Object.entries(groupedNav).map(([group, items]) => (
          <div key={group} className="mb-5">
            <p className="px-3 pb-2 pt-1 text-[9px] font-bold uppercase tracking-[.18em] text-white/35">{group}</p>
            <div className="space-y-1">
              {items.map(item => {
                const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href + '/'));
                const Icon = item.icon;
                return <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)}
                  className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[12px] transition-all duration-150 ${active ? 'bg-[#00A082] text-white shadow-lg shadow-black/10 font-semibold' : 'text-white/60 hover:bg-white/[0.07] hover:text-white'}`}>
                  <Icon size={16} strokeWidth={active ? 2.3 : 1.8} />
                  <span className="min-w-0 flex-1">{item.label}</span>
                  {(queue[item.href] || (item.href === '/dashboard/support' ? supportWaiting : item.href === '/dashboard/requests' ? requestBadge : item.href === '/dashboard/account-deletions' ? deletionBadge : 0)) > 0 && <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${active ? 'bg-white text-[#00806A]' : item.href === '/dashboard/support' || item.href === '/dashboard/safety' ? 'bg-red-500 text-white' : 'bg-amber-400 text-slate-900'}`}>{queue[item.href] || (item.href === '/dashboard/requests' ? requestBadge : item.href === '/dashboard/account-deletions' ? deletionBadge : supportWaiting)}</span>}
                  {active && <ChevronRight size={14} className="text-white/70" />}
                </Link>;
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="mx-4 mb-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
        <p className="text-[10px] font-semibold text-white/80">Zana platform</p><p className="mt-1 text-[10px] text-white/40">Mobility · Delivery · Commerce</p>
        <div className="mt-3 flex items-center gap-1.5">
          {([{ id: 'light', icon: Sun }, { id: 'dark', icon: Moon }, { id: 'system', icon: Smartphone }] as const).map(o => <button key={o.id} onClick={() => setChoice(o.id)} className={`flex h-7 flex-1 items-center justify-center rounded-lg transition ${choice === o.id ? 'bg-white text-slate-900' : 'text-white/50 hover:bg-white/10 hover:text-white'}`} aria-label={o.id}><o.icon size={13}/></button>)}
        </div>
      </div>
      <button onClick={handleLogout} className="mx-3 mb-4 flex items-center gap-3 rounded-xl px-3 py-3 text-xs font-medium text-white/50 transition hover:bg-red-500/10 hover:text-red-300"><LogOut size={16}/> Sign out <span className="ml-auto text-[10px] text-white/25">↗</span></button>
    </>
  );

  return (
    <div className="admin-workspace flex min-h-screen bg-[#F5F7F8] text-slate-900">
      <aside className="admin-sidebar hidden w-[252px] shrink-0 flex-col md:flex">{renderSidebar()}</aside>
      <div className="min-w-0 flex-1">
        <header className="admin-topbar sticky top-0 z-20 flex h-[72px] items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => setMobileOpen(o => !o)} className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 md:hidden" aria-label="Open navigation">{mobileOpen ? <X size={18}/> : <Menu size={18}/>}</button>
            <div className="min-w-0"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.16em] text-slate-400"><span>Zana</span><ChevronRight size={12}/><span className="truncate">{pageTitle}</span></div><h1 className="mt-1 truncate text-base font-bold tracking-tight text-slate-900 sm:text-lg">{pageTitle}</h1></div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <label className="hidden items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-[#00A082] lg:flex"><Search size={15} className="text-slate-400"/><input value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && query.trim()) router.push('/dashboard?search=' + encodeURIComponent(query.trim())); }} placeholder="Quick search…" className="w-32 bg-transparent text-xs outline-none placeholder:text-slate-400 xl:w-44"/><span className="flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1 text-[9px] text-slate-400"><Command size={9}/> K</span></label>
            <div className="hidden h-8 w-px bg-slate-200 sm:block"/>
            <div className="hidden text-right sm:block"><p className="text-xs font-semibold text-slate-800">{mode === 'senior' ? 'Administrator' : 'Operations staff'}</p><p className="mt-0.5 text-[10px] text-slate-400">{mode === 'senior' ? 'Full access' : 'Limited access'}</p></div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E3F5F1] text-xs font-extrabold text-[#00806A] ring-1 ring-[#00A082]/15">{mode === 'senior' ? 'AD' : 'ST'}</div>
          </div>
        </header>
        {mobileOpen && <div className="fixed inset-0 z-40 flex md:hidden"><button className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} aria-label="Close navigation"/><aside className="admin-sidebar relative z-10 flex h-full w-[285px] flex-col shadow-2xl"><div className="flex justify-end px-3 pt-3"><button onClick={() => setMobileOpen(false)} className="rounded-lg p-2 text-white/70 hover:bg-white/10" aria-label="Close menu"><X size={18}/></button></div>{renderSidebar()}</aside></div>}
        <main className="admin-main min-w-0 p-4 sm:p-6 lg:p-8">{storageOff && <div role="alert" className="mx-auto mb-4 block w-full max-w-[1600px] rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">File storage is not connected, so photos and documents cannot be uploaded. Add the Bunny.net storage details on the server.</div>}{keyDue && <a href="/dashboard/eversend" className={"mx-auto mb-4 block w-full max-w-[1600px] rounded-2xl border px-4 py-3 text-sm font-semibold " + ((keyDue.status === "OVERDUE" || keyDue.status === "REVOKED") ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900")}>{keyDue.status === "REVOKED" ? "Eversend keys are revoked and payments are paused. Tap to enter new keys." : <>{keyDue.status === "OVERDUE" ? "Eversend API keys are overdue for rotation" : "Eversend API keys are due for rotation soon"} ({keyDue.days} days old). Tap to rotate safely.</>}</a>}{noticeOpen && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4"><div className="w-full max-w-md rounded-2xl bg-white p-5"><h2 className="text-lg font-black text-slate-900">How your work time is recorded</h2><p className="mt-2 text-sm text-slate-700">While you use this workspace we record when you sign in and out, and the minutes you are actually active (the page is open and you are clicking or typing). Idle time is not counted, and you are signed out after 30 minutes of inactivity. We also record your reply speed, resolved cases and customer ratings. This is used for performance points, the CSR of the week and compensation. You can see your own figures any time under My performance.</p><button onClick={() => { api.post('/admin/performance/notice', {}).catch(() => {}); setNoticeOpen(false); }} className="mt-4 w-full rounded-xl bg-[#00806A] py-2.5 text-sm font-bold text-white">I understand</button></div></div>}<div className="mx-auto w-full max-w-[1600px]">{children}</div><footer className="mx-auto mt-10 flex max-w-[1600px] flex-col gap-2 border-t border-slate-200/70 pt-4 text-[10px] text-slate-400 sm:flex-row sm:items-center sm:justify-between"><span>© {new Date().getFullYear()} Zana Ride · Operations platform</span><span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/> Workspace ready</span></footer></main>
      </div>
    </div>
  );
}