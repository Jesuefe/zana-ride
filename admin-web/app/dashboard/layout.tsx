'use client';

import AdminShell from '../../components/AdminShell';

// One shell for every dashboard page: the sidebar and top bar stay mounted while only the page content changes.
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
