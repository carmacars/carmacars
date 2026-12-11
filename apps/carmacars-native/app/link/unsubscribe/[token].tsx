import { useState } from 'react';
import { Linking, Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import type { AccountResponses } from '@/logic/account/shared';
import { color, space, type } from '@/theme';
import { Appear, Busy, Button, Failed, Notice, Screen, Small } from '@/ui/kit';

// The unsubscribe link of every marketing email (/unsubscribe?token=, web app/unsubscribe/page.tsx): come-back offers and
// review requests. Opening the link changes nothing (mail scanners open links); the button does. Booking and account
// emails continue.
type Info = AccountResponses['link.unsubscribe'];

export default function Unsubscribe() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api, open } = useApp();
  const r = useLoad<Info>(`link:unsub:${token}`, () => api.call('link.unsubscribe', { params: { token } }));
  const { busy, error, act } = useAct();
  const [done, setDone] = useState(false);
  if (r.loading) return <Screen><Busy label="Opening" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const i = r.data;
  const go = async () => { const x = await act('unsub', () => api.call('link.unsubscribeDo', { params: { token } })); if (x.ok) setDone(true); };
  return (
    <Screen testID="unsubscribe">
      <Stack.Screen options={{ title: 'Unsubscribe' }} />
      <Appear>
        {!i.valid ? (<>
          <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>This link does not work</Text>
          <Text style={type.lead}>It may be incomplete. Use the link at the bottom of the email again{i.public_email ? <>, or write to <Text accessibilityRole="link" style={{ color: color.red }} onPress={() => void Linking.openURL(`mailto:${i.public_email}`)}>{i.public_email}</Text> and we will take you off the list</> : null}.</Text>
        </>) : i.already_unsubscribed || done ? (<>
          <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>You are unsubscribed</Text>
          <Text style={[type.lead, { marginBottom: space.sm }]} accessibilityLiveRegion="polite">{i.masked_email} will get no more offers or review requests from {i.brand}. Emails about your bookings and your account still arrive.</Text>
          <Small>Changed your mind? Turn offers back on in your account under Notifications.</Small>
        </>) : (<>
          <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>Unsubscribe from offers</Text>
          <Text style={[type.lead, { marginBottom: space.md }]}>Stop offers and review requests to {i.masked_email}. Emails about your bookings and your account still arrive.</Text>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Button label="Unsubscribe" onPress={() => void go()} busy={busy === 'unsub'} testID="unsubscribe-do" />
        </>)}
      </Appear>
      <Button variant="ghost" label={`Back to ${i.brand}`} onPress={() => open('/')} style={{ marginTop: space.md }} />
    </Screen>
  );
}
