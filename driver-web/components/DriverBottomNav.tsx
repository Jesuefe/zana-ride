'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useLang } from '../lib/LangContext';
import { CalendarClock, Car, Home, Package, TrendingUp, User } from 'lucide-react';
import { getAirportHome, useAirportDriver } from '../lib/airport';

const HIDE_ON = ['/login', '/signup', '/trip', '/support'];

export default function DriverBottomNav() {
  const { dt } = useLang();
  const pathname = usePathname();
  const router = useRouter();
  const airport = useAirportDriver();
  const [waiting, setWaiting] = useState(0);

  // Airport drivers see how many airport requests are waiting for their answer.
  useEffect(() => {
    if (!airport) return;
    let off = false;
    const load = () => getAirportHome().then(h => { if (!off) setWaiting(h.offers.length); }).catch(() => {});
    load();
    const t = setInterval(load, 15000);
    return () => { off = true; clearInterval(t); };
  }, [airport]);

  if (HIDE_ON.some(p => pathname.startsWith(p))) return null;

  // Airport drivers have Rides and Appointments, and no Deliveries tab. Everyone else is unchanged.
  const tabs = airport
    ? [
        { href: '/', label: 'Rides', icon: Car, badge: 0 },
        { href: '/appointments', label: 'Appointments', icon: CalendarClock, badge: waiting },
        { href: '/earnings', label: 'Earnings', icon: TrendingUp, badge: 0 },
        { href: '/profile', label: 'Profile', icon: User, badge: 0 },
      ]
    : [
        { href: '/', label: 'Home', icon: Home, badge: 0 },
        { href: '/deliveries', label: 'Deliveries', icon: Package, badge: 0 },
        { href: '/earnings', label: 'Earnings', icon: TrendingUp, badge: 0 },
        { href: '/profile', label: 'Profile', icon: User, badge: 0 },
      ];

  return (
    <nav data-bottom-nav className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-gray-100 safe-area-pb">
      <div className="flex items-center max-w-[480px] mx-auto">
        {tabs.map(({ href, label, icon: Icon, badge }) => {
          const active = pathname === href || (href !== '/' && pathname.startsWith(href));
          return (
            <button
              key={href}
              onClick={() => router.push(href)}
              className="flex-1 flex flex-col items-center gap-1 py-2.5"
            >
              <span className="relative">
                <Icon
                  size={22}
                  className={active ? 'text-zana-primary' : 'text-gray-400'}
                  strokeWidth={active ? 2.5 : 1.8}
                />
                {badge > 0 && <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">{badge}</span>}
              </span>
              <span className={`text-[10px] font-medium ${active ? 'text-zana-primary' : 'text-gray-400'}`}>
                {dt(label)}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
