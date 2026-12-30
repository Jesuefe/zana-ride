'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { Home, Package, Wallet, User } from 'lucide-react';
import { useLang } from '../lib/LangContext';

const items = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/orders', label: 'Orders', icon: Package },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
  { href: '/profile', label: 'Profile', icon: User },
];

export default function BottomNav() {
  const pathname = usePathname();
  const { t } = useLang();

  // While a text field is focused (keyboard open) the bottom nav and sticky action bars would sit on
  // top of the field and its suggestions. Flag it on <html> so CSS can hide them, and keep the field in view.
  useEffect(() => {
    const isField = (el: EventTarget | null) => el instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(el.tagName) && !['checkbox', 'radio', 'file', 'button', 'submit'].includes((el as HTMLInputElement).type);
    const on = (e: FocusEvent) => {
      if (!isField(e.target)) return;
      document.documentElement.dataset.kb = '1';
      const el = e.target as HTMLElement;
      window.setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
    };
    const off = () => window.setTimeout(() => { if (!isField(document.activeElement)) delete document.documentElement.dataset.kb; }, 100);
    document.addEventListener('focusin', on);
    document.addEventListener('focusout', off);
    return () => { document.removeEventListener('focusin', on); document.removeEventListener('focusout', off); delete document.documentElement.dataset.kb; };
  }, []);
  const hidden = ['/login', '/signup', '/verify', '/waitlist', '/onboarding', '/forgot-password', '/search', '/ride-options', '/tracking', '/rentals/car'].includes(pathname);
  if (hidden) return null;

  return (
    <nav aria-label={t('Main navigation')} className="zana-bottom-nav" data-bottom-nav>
      {items.map((item) => {
        const active = pathname === item.href;
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`zana-bottom-nav-item ${active ? 'zana-bottom-nav-active' : ''}`}
          >
            <Icon size={20} strokeWidth={active ? 2.4 : 2} />
            <span>{t(item.label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
