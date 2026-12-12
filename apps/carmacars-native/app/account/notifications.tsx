import { useEffect, useState } from 'react';
import { LayoutAnimation, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useAct, useLoad } from '@/app-state';
import { noTags, type AccNotice } from '@/logic/account/shared';
import { when } from '@/logic/format';
import { color, font, radius, space, type } from '@/theme';
import { Busy, Button, Check, Failed, H2, Screen, Small } from '@/ui/kit';
import { AccountTabs, Head, Say, Section } from '@/ui/account/parts';
import { NotifyPrefs } from '@/ui/account/notify-prefs';
import { RenterTop } from '@/ui/account/top';

// Account > Notifications (/account/profile?tab=notifications, web NotificationsTab.tsx): the messages from CarmaCars
// with Mark as read, the offers and news email consent, then the notification preferences of the renter portal.
export default function Notifications() {
  const { api, open } = useApp();
  const r = useLoad<{ items: AccNotice[]; marketing: boolean; marketing_text: string }>('account:notifications', () => api.call('account.notifications'));
  const a = useAct();
  const [mk, setMk] = useState(false);
  useEffect(() => { if (r.data) setMk(r.data.marketing); }, [r.data]);
  const read = async (ids: string[] | null) => {
    const x = await a.act('read', () => api.call('notices.read', { body: { ids: ids ?? undefined } }));
    if (x.ok) { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); r.reload(); }
  };
  const marketing = async (v: boolean) => {
    setMk(v);
    const x = await a.act('mk', () => api.call('account.marketing', { body: { on: v } }));
    if (!x.ok) setMk(!v);
  };
  const items = r.data?.items ?? [];
  const unread = items.filter((n) => !n.read_at);
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="account-notifications">
      <Stack.Screen options={{ title: 'Account' }} />
      <RenterTop />
      <Head title="Account" purpose="Messages from CarmaCars, and which optional emails you get." />
      <AccountTabs on="notifications" />
      {r.loading ? <Busy label="Loading your messages" /> : !r.data ? <Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /> : (<>
        <H2>Messages</H2>
        {items.length === 0 ? (
          <View style={{ paddingVertical: space.lg }}><Text style={[type.h3, { marginBottom: space.xs }]}>No notifications yet.</Text><Small>Offers, payments and pickup details appear here and by email.</Small></View>
        ) : (<>
          {unread.length > 0 ? <Button variant="outline" label="Mark all as read" disabled={!!a.busy} onPress={() => void read(null)} testID="notices-read-all" /> : null}
          {items.map((n) => (
            <View key={n.id} style={{ borderLeftWidth: 3, borderLeftColor: n.read_at ? color.line : color.red, paddingLeft: space.md, paddingVertical: space.sm, marginBottom: space.sm, backgroundColor: n.read_at ? color.white : color.field, borderRadius: radius.sm }}
              accessibilityLabel={`${noTags(n.title)}${n.read_at ? '' : ' (unread)'}`}>
              <Text style={[type.body, { fontFamily: n.read_at ? font.text : font.semi, color: color.ink }]}>{noTags(n.title)}</Text>
              {n.body ? <Small>{noTags(n.body)}</Small> : null}
              <Small style={{ color: color.quiet }}>{when(n.created_at)}</Small>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                {n.url && /^\/(?!\/)/.test(n.url) ? <Button variant="outline" label="Open" style={{ marginBottom: 0, minHeight: 40 }} onPress={() => open(n.url!)} /> : null}
                {!n.read_at ? <Button variant="outline" label="Mark as read" style={{ marginBottom: 0, minHeight: 40 }} onPress={() => void read([n.id])} /> : null}
              </View>
            </View>))}
        </>)}
        <Section title="Offers and news">
          <Check label={`CarmaCars offers and news by email. ${r.data.marketing_text}`} on={mk} onChange={(v) => void marketing(v)} testID="marketing" />
          <Small>Booking, payment and safety messages are always sent.</Small>
          {a.error ? <View style={{ marginTop: space.sm }}><Say tone="bad">{a.error}</Say></View> : null}
        </Section>
        <H2>Notification preferences</H2>
        <NotifyPrefs portal="renter" idp="np-renter" />
      </>)}
    </Screen>
  );
}
