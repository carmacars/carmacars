// Notification preferences (release 48, web features/notifications/NotificationPrefs.tsx). Build once (REQ-791): one panel
// for Account > Notifications, Settings > Notifications, the owner's and the investor's account: the loader in
// src/ui/owner-account.tsx, which draws the shared NotificationPrefs counterpart (src/ui/clients/settings).
export type PrefPortal = 'renter' | 'owner' | 'investor' | 'staff' | 'admin';
export { NotifyPrefs } from '@/ui/owner-account';
