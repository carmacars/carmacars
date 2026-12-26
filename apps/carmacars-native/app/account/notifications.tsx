import { useEffect, useState } from 'react';
import { LayoutAnimation, View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useAct, useLoad } from '@/app-state';
import type { AccNotice } from '@/logic/account/shared';
import { space } from '@/theme';
import { Busy, Check, Failed, H2, Screen, Small } from '@/ui/kit';
import { AccountTabs, Say, Section } from '@/ui/account/parts';
import { NotifyPrefs } from '@/ui/account/notify-prefs';
import { NoticeList } from '@/ui/owner-account';
import { RenterTop } from '@/ui/account/top';

// Account > Notifications (/account/profile?tab=notifications, web NotificationsTab.tsx): the messages from CarmaCars
// with Mark as read, the offers and news email consent, then the notification preferences of the renter portal.
export default function Notifications() {
  const { api } = useApp();
  const r = useLoad<{ items: AccNotice[]; marketing: boolean; marketing_text: string }>('account:notifications', () => api.call('account.notifications'));
  const a = useAct();
  const [mk, setMk] = useState(false);
  useEffect(() => { if (r.data) setMk(r.data.marketing); }, [r.data]);
  const marketing = async (v: boolean) => {
    setMk(v);
    const x = await a.act('mk', () => api.call('account.marketing', { body: { on: v } }));
    if (!x.ok) setMk(!v);
  };
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="account-notifications" grouped>
      <Stack.Screen options={{ title: 'Account' }} />
      <RenterTop />
      <AccountTabs on="notifications" />
      {r.loading ? <Busy label="Loading your messages" /> : !r.data ? <Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /> : (<>
        <H2>Messages</H2>
        <NoticeList items={r.data.items} onChanged={() => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); r.reload(); }} />
        <Section title="Offers and news" icon="megaphone">
          <Check label={`CarmaCars offers and news by email. ${r.data.marketing_text}`} on={mk} onChange={(v) => void marketing(v)} testID="marketing" />
          <Small>Booking, payment and safety messages are always sent.</Small>
          {a.error ? <View style={{ marginTop: space.sm }}><Say tone="bad">{a.error}</Say></View> : null}
        </Section>
        <NotifyPrefs portal="renter" idp="np-renter" />
      </>)}
    </Screen>
  );
}
