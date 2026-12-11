import { OwnerAccountScreen } from './account';

// /owner/notifications: the site redirects it to Account > Notifications (the messages, Offers and news, and the owner
// portal's notification preferences, src/ui/owner-account.tsx NotifyPrefs); the app opens that tab.
export default function OwnerNotifications() {
  return <OwnerAccountScreen initial="notifications" />;
}
