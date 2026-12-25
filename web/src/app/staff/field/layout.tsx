import '@/styles/field.css';
import '@/styles/field-portal.css';
import '@/styles/ui-kit.css';
import type { Metadata, Viewport } from 'next';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { QueueRunner } from '@/features/field/queue';

// "Add to Home Screen" opens the field work full screen (06-field.md section 1): the manifest and icons.
// No service worker: nothing personal is cached on the phone.
export const metadata: Metadata = {
  manifest: '/staff/field/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'CarmaCars staff', statusBarStyle: 'black' },
  icons: { icon: [{ url: '/staff/field/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: [{ url: '/staff/field/apple-touch-icon.png', sizes: '180x180' }] }
};
export const viewport: Viewport = { themeColor: '#000000' };

// Field work inside the staff portal (0197): the field pages keep their own phone-first column (06-field.md); the staff
// frame around them gives the menu, the guide and Sign out. Every page checks field work itself (requireStaff).
// REQ-1307: no second bar here: the pages are in the staff menu, and on a phone in the portal's bottom bar with Camera (top-bar/links.ts).
export default async function FieldLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser().catch(() => null);
  const roles = user ? await rolesOf(user.id).catch(() => null) : null;
  return <div className="fd fd--in-staff"><div className="fd__frame">{children}</div>{user && roles?.field ? <QueueRunner me={user.id} /> : null}</div>;
}
