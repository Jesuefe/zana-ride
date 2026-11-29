import type { Metadata, Viewport } from "next";
import { ThemeProvider } from '../lib/ThemeContext';
import SplashGate from '../components/SplashGate';
import "./globals.css";
import { LangProvider } from "../lib/LangContext";
import BottomNav from "../components/BottomNav";
import RealtimeNotificationAlert from "../components/RealtimeNotificationAlert";
import AuthGuard from "../components/AuthGuard";
import IncomingCallHost from "../components/IncomingCallHost";

export const metadata: Metadata = {
  title: "Zana",
  description: "Rides, deliveries, and more in Kigali",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="overflow-x-hidden bg-gray-50">
        <LangProvider>
          <ThemeProvider>
            <AuthGuard>
              <div className="app-shell w-full relative">
                <SplashGate><div className="app-page">{children}</div></SplashGate></div>
              <BottomNav />
              <RealtimeNotificationAlert />
              <IncomingCallHost />
            </AuthGuard>
          </ThemeProvider>
        </LangProvider>
      </body>
    </html>
  );
}
