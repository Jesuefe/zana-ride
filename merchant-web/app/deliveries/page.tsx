'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Merchants manage their business here; they do not order couriers from this app.
export default function Redirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/'); }, [router]);
  return null;
}
