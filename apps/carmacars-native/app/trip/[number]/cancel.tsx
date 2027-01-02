import { useState } from 'react';
import { Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { font, type, TITLE } from '@/theme';
import { Busy, Button, Field, Notice, P, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { Dl, Section, useGo } from '@/ui/renter/parts';
import { forgetTrip, useView } from '@/ui/renter/load';
import { Withdraw } from '@/ui/renter/forms';
import { RenterTop } from '@/ui/account/top';


// Cancel (the site's /account/bookings/[number]/cancel): the times, the rule and the refund from
// public.my_cancellation_preview, then type the booking number to confirm. Before confirmation a request is withdrawn.
export default function Cancel() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api } = useApp();
  const router = useRouter();
  const go = useGo();
  const v = useView('renter.cancel', number);
  const a = useAct();
  const [typed, setTyped] = useState('');
  const [done, setDone] = useState(false);
  const [wrong, setWrong] = useState(false);
  if (v.loading) return <Screen grouped><Busy label="Loading" /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const c = v.data;
  const toTrip = () => router.replace(`/trip/${number}` as never);
  if (c.mode === 'withdraw') return (
    <Screen grouped testID="cancel-withdraw"><Stack.Screen options={{ title: `Booking ${number}` }} />
      <Text accessibilityRole="header" style={TITLE}>Withdraw your request</Text>
      <Section><P>This booking is not confirmed yet and no money has moved.</P><Withdraw number={number} onDone={toTrip} /></Section>
    </Screen>
  );
  if (c.mode === 'cancelled' || done) return (
    <Screen grouped testID="cancelled"><Stack.Screen options={{ title: `Booking ${number}` }} />
      <Notice tone="ok" title="Booking cancelled">{done ? 'We have your cancellation. Any refund goes back the way you paid, within 10 business days.' : c.cancelled_text ?? ''}</Notice>
      {done ? <Button label="Back to the booking" onPress={toTrip} /> : <Button label="Your trips" onPress={() => router.replace('/trips' as never)} />}
    </Screen>
  );
  if (c.mode === 'none') return <Screen grouped testID="cancel-none"><Stack.Screen options={{ title: `Booking ${number}` }} />
    <Text accessibilityRole="header" style={TITLE}>Nothing to cancel</Text>
    <Section><P>Only a confirmed booking that has not started can be cancelled here. Your booking shows what you can do now.</P><Button label="Back to the booking" onPress={toTrip} /></Section>
  </Screen>;
  return (
    <Screen grouped testID="cancel" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <RenterTop />
      <Text accessibilityRole="header" style={TITLE}>Cancel booking</Text>
      <Section title="What you get back" testID="cancel-preview">
        {c.non_refundable ? <Notice tone="warn">This booking is non-refundable.</Notice> : null}
        {c.no_refund ? <Notice tone="warn">No refund applies.</Notice> : null}
        <Dl rows={c.rows} />
        <Small>The deposit is a hold on the day of pickup, so none is held now.</Small>
        <Button label="Cancellation policy" variant="text" onPress={() => go('/cancellation-policy')} />
      </Section>
      <Section title="Confirm">
        {c.can_cancel ? (<>
          <Field label={`Type ${number} to confirm`} value={typed} onChangeText={(t) => { setTyped(t); setWrong(false); }} autoCapitalize="characters" autoCorrect={false} autoComplete="off" error={wrong ? `Type ${number} here first.` : a.fieldErrors.confirm ?? a.error} />
          <Button label={a.busy ? 'Cancelling' : 'Cancel booking'} busy={!!a.busy} testID="cancel-go"
            onPress={() => typed.trim().toUpperCase() !== number.toUpperCase() ? setWrong(true) : void a.act('cancel', () => api.call('trip.cancel', { params: { number }, body: { typed } })).then((r) => { if (r.ok) { forgetTrip(); setDone(true); } })} />
        </>) : <Text style={[type.body, { fontFamily: font.text }]}>{c.message ?? 'This booking cannot be cancelled online. Call us.'}</Text>}
      </Section>
    </Screen>
  );
}
