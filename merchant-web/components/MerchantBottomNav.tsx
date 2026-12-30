'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Home, ShoppingBag, Truck, Wallet, UserRound, UtensilsCrossed, Car, CalendarDays, ClipboardList } from 'lucide-react';
import { useRentalShop } from '../lib/useRentalShop';
import { useLang } from '../lib/LangContext';

const merchantItems = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/orders', label: 'Orders', icon: ShoppingBag },
  { href: '/products', label: 'Menu', icon: UtensilsCrossed },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
  { href: '/profile', label: 'Profile', icon: UserRound },
];

const rentalItems = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/fleet', label: 'Fleet', icon: Car },
  { href: '/calendar', label: 'Calendar', icon: CalendarDays },
  { href: '/bookings', label: 'Bookings', icon: ClipboardList },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
];

const agentItems = [
  { href: '/agent?view=overview', label: 'Home', icon: Home },
  { href: '/agent?view=orders', label: 'Orders', icon: ShoppingBag },
  { href: '/agent?view=deliveries', label: 'Deliveries', icon: Truck },
  { href: '/agent?view=wallet', label: 'Wallet', icon: Wallet },
  { href: '/profile', label: 'Profile', icon: UserRound },
];

export default function MerchantBottomNav() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { t } = useLang();
  const rentalShop = useRentalShop();

  // Do not show authenticated navigation on sign-in or onboarding screens.
  if (['/login', '/register', '/forgot-password', '/support'].includes(pathname)) return null;

  const isAgent = pathname === '/agent' || pathname.startsWith('/agent/');
  const items = isAgent ? agentItems : rentalShop === null ? [] : rentalShop ? rentalItems : merchantItems;
  const currentView = searchParams.get('view') || 'overview';



  return (
    <nav aria-label="Merchant navigation" data-bottom-nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] md:max-w-[640px] lg:max-w-[760px] bg-white border-t border-zana-border flex items-center justify-around px-1 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] z-30">
      {items.map((item) => {
        const Icon = item.icon;
        const view = item.href.includes('?view=') ? item.href.split('?view=')[1] : null;
        const active = isAgent
          ? currentView === (view || 'overview')
          : item.href === '/' ? pathname === '/' : pathname === item.href || pathname.startsWith(item.href + '/') || (item.href === '/bookings' && pathname === '/booking');

        return (
          <a
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 px-2 py-1 min-w-0 ${active ? 'text-zana-primary' : 'text-zana-muted'}`}
          >
            <Icon size={19} strokeWidth={active ? 2.4 : 2} />
            <span className="text-[10px]">{t(item.label)}</span>
          </a>
        );
      })}

    </nav>
  );
}
