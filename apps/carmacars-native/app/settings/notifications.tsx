import { useState } from 'react';
import { Stack } from 'expo-router';
import { useApp } from '@/app-state';
import { Screen } from '@/ui/kit';
import { NotifyPrefs } from '@/ui/owner-account';

// Notification preferences (release 48): the same choices as the website's Notifications page, saved to the same place.
// Each kind by push, email and text; quiet hours; instant or a daily or weekly summary. The kinds marked Always on are
// about security, agreements, money and bookings (for staff, assigned work and access): the site refuses to switch them
// off. The body is src/ui/owner-account.tsx NotifyPrefs, which the owner's Account > Notifications shows too.
export default function NotificationPreferences() {
  const { me } = useApp();
  const portal = me?.roles.admin ? 'admin' : me?.roles.staff || me?.roles.field ? 'staff' : me?.roles.owner ? 'owner' : me?.roles.investor ? 'investor' : 'renter';
  const [version, setVersion] = useState(0);
  return (
    <Screen onRefresh={() => setVersion((v) => v + 1)} testID="notify-prefs">
      <Stack.Screen options={{ title: 'Notifications' }} />
      <NotifyPrefs portal={portal} version={version} />
    </Screen>
  );
}
