'use client';

import { usePathname } from 'next/navigation';
import DriverBottomNav from './DriverBottomNav';
import SplashGate from './SplashGate';
import AuthGuard from './AuthGuard';
import { ThemeProvider } from '../lib/ThemeContext';
import LanguageSelector from './LanguageSelector';
import GlobalCallNotification from './GlobalCallNotification';
import RealtimeNotificationAlert from './RealtimeNotificationAlert';
import UpdatePrompt from './UpdatePrompt';

// Screens reached before a driver has an account. The bottom navigation
// makes no sense on these, and showing it implies the app is usable.
const PRE_LOGIN = [
  '/login', '/signup', '/verify', '/onboarding',
  '/forgot-password',
];

export default function DriverShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const preLogin = PRE_LOGIN.includes(pathname);

  return (
    <AuthGuard>
      <div className="app-frame w-full max-w-[480px] mx-auto">
        <SplashGate>
          <ThemeProvider><div className="app-page">{children}</div></ThemeProvider>
        </SplashGate>
        {!preLogin && <GlobalCallNotification />}
        {!preLogin && <RealtimeNotificationAlert />}
        {!preLogin && <UpdatePrompt />}
      {!preLogin && (
          <div className="fixed top-3 right-3 z-[60]">
            <LanguageSelector variant="floating" />
          </div>
        )}
      </div>
      {!preLogin && <DriverBottomNav />}
    </AuthGuard>
  );
}
