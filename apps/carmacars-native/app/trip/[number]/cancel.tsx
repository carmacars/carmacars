import { useState } from 'react';
import { Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { font, type } from '@/theme';
import { Busy, Button, Failed, Field, Notice, P, Screen, Small } from '@/ui/kit';
import { Dl, Section, useGo } from '@/ui/renter/parts';
import { forgetTrip, useView } from '@/ui/renter/load';

// Cancel (the site's /account/bookings/[number]/cancel): the times, the rule and the refund from
// public.my_cancellation_preview, then type the booking number to confirm. Before confirmation a request is withdrawn.
export function Withdraw({ number, onDone }: { number: string; onDone: () => void }) {
  const { api } = useApp();
  const [sure, setSure] = useState(false);
  const a = useAct();
  if (!sure) return <Button label="Withdraw request" variant="ghost" onPress={() => setSure(true)} testID="withdraw" />;
  return (
    <Notice>
      <P>Withdraw this request? No money has moved, so nothing is refunded or charged.</P>
      {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
      <Button label={a.busy ? 'Withdrawing' : 'Yes, withdraw'} busy={!!a.busy} onPress={() => void a.act('w', () => api.call('renter.withdraw', { params: { number } })).then((r) => { if (r.ok) { forgetTrip(); onDone(); } })} />
      <Button label="Keep it" variant="ghost" onPress={() => setSure(false)} />
    </Notice>
  );
}

export default function Cancel() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api } = useApp();
  const router = useRouter();
  const go = useGo();
  const v = useView('renter.cancel', number);
  const a = useAct();
  const [typed, setTyped] = useState('');
  const [done, setDone] = useState(false);
  if (v.loading) return <Busy label="Loading" />;
  if (!v.data) return <Failed message={v.error ?? 'Not loaded.'} onRetry={v.reload} />;
  const c = v.data;
  const toTrip = () => router.replace(`/trip/${number}` as never);
  if (c.mode === 'withdraw') return (
    <Screen testID="cancel-withdraw"><Stack.Screen options={{ title: `Booking ${number}` }} />
      <Text accessibilityRole="header" style={type.h1}>Withdraw your request</Text>
      <Section><P>This booking is not confirmed yet and no money has moved.</P><Withdraw number={number} onDone={toTrip} /></Section>
    </Screen>
  );
  if (c.mode === 'cancelled' || done) return (
    <Screen testID="cancelled"><Stack.Screen options={{ title: `Booking ${number}` }} />
      <Notice tone="ok" title="Booking cancelled">{done ? 'We have your cancellation. Any refund is sent to your card within 10 business days.' : c.cancelled_text ?? ''}</Notice>
      {done ? <Button label="Back to the booking" onPress={toTrip} /> : <Button label="Your trips" onPress={() => router.replace('/trips' as never)} />}
    </Screen>
  );
  if (c.mode === 'none') return <Screen><Stack.Screen options={{ title: `Booking ${number}` }} /><Button label="Back to the booking" onPress={toTrip} /></Screen>;
  return (
    <Screen testID="cancel" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <Text accessibilityRole="header" style={type.h1}>Cancel booking</Text>
      <Section title="What you get back" testID="cancel-preview">
        {c.non_refundable ? <Notice tone="warn">This booking is non-refundable.</Notice> : null}
        {c.no_refund ? <Notice tone="warn">No refund applies.</Notice> : null}
        <Dl rows={c.rows} />
        <Small>The deposit is a hold on the day of pickup, so none is held now.</Small>
        <Button label="Cancellation policy" variant="ghost" onPress={() => go('/cancellation-policy')} />
      </Section>
      <Section title="Confirm">
        {c.can_cancel ? (<>
          <Field label={`Type ${number} to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} autoComplete="off" error={a.fieldErrors.confirm ?? a.error} />
          <Button label={a.busy ? 'Cancelling' : 'Cancel booking'} busy={!!a.busy} testID="cancel-go"
            onPress={() => void a.act('cancel', () => api.call('trip.cancel', { params: { number }, body: { typed } })).then((r) => { if (r.ok) { forgetTrip(); setDone(true); } })} />
        </>) : <Text style={[type.body, { fontFamily: font.text }]}>{c.message ?? 'This booking cannot be cancelled online. Call us.'}</Text>}
      </Section>
    </Screen>
  );
}
