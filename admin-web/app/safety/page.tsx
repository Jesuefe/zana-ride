import { redirect } from 'next/navigation';

// Old address kept so bookmarks and alerts still work. Safety now lives inside the dashboard.
export default function SafetyRedirect() {
  redirect('/dashboard/safety');
}
