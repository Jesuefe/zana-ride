import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Join the Zana Ride Waitlist',
  description: 'Get early access to Zana Ride in Kigali. Join the waitlist for rides, deliveries, food and everyday shopping.',
  alternates: { canonical: '/waitlist' },
  openGraph: { title: 'Join the Zana Ride Waitlist', description: 'Be first to move with Zana in Kigali.', url: 'https://zanaride.rw/waitlist', type: 'website' },
};

export default function WaitlistLayout({ children }: { children: React.ReactNode }) { return children; }
