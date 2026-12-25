import { Redirect, Stack } from 'expo-router';
import { useApp } from '@/app-state';
import { Busy, Screen } from '@/ui/kit';
import { NotifyPrefs } from '@/ui/account/notify-prefs';

// Notification preferences (release 48): the same choices as the website's Notifications page, saved to the same place,
// for the portal the person works in. The panel is src/ui/account/notify-prefs.tsx (also on Account > Notifications).
export default function NotificationPreferences() {
  const { me, session } = useApp();
  const portal = me?.roles.admin ? 'admin' : me?.roles.staff || me?.roles.field ? 'staff' : me?.roles.owner ? 'owner' : me?.roles.investor ? 'investor' : 'renter';
  // opened by a link on a cold start: the person is read first, or an owner would land on the renter's page
  if (session && !me) return <Screen testID="notify-prefs" grouped><Stack.Screen options={{ title: 'Notifications' }} /><Busy label="Loading your notifications" /></Screen>;
  // a renter's notifications are the site's Account > Notifications page: the messages, offers and news, then these choices
  if (portal === 'renter') return <Redirect href={'/account/notifications' as never} />;
  return (
    <Screen testID="notify-prefs" grouped>
      <Stack.Screen options={{ title: 'Notifications' }} />
      <NotifyPrefs portal={portal} />
    </Screen>
  );
}
