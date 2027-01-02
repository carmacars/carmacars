import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { money } from '@/logic/format';
import { openSite } from '@/native';
import { color, font, space, type } from '@/theme';
import { Busy, Button, P, Pair, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { Section } from '@/ui/renter/parts';
import { PayOffline } from '@/ui/renter/money';
import { useView } from '@/ui/renter/load';

// Pay for your add-ons (the site's /account/bookings/[number]/addons/pay): what is due and how to pay it. With card
// payments on, the card form opens on the site as the pay screen's does; with them off, e-Transfer or direct deposit.
export default function AddonPay() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { config } = useApp();
  const router = useRouter();
  const v = useView('renter.addonPay', number);
  if (v.loading) return <Screen grouped><Busy /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const u = v.data;
  return (
    <Screen grouped testID="renter-addon-pay" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <Text style={[type.eyebrow, { color: color.red }]}>Your add-ons</Text>
      <Text accessibilityRole="header" style={[type.h1, { marginTop: space.xs }]}>Pay for your add-ons</Text>
      <P style={{ color: color.muted }}>{u.car}, {u.dates}</P>
      {u.total_cents <= 0 ? (
        <Section title="Nothing to pay" testID="addon-pay-nothing">
          <P>Every add-on on this booking is paid.</P>
          <Button label="Back to the booking" onPress={() => router.replace(`/trip/${number}` as never)} />
        </Section>
      ) : <>
        <Section title="What you pay now" testID="addon-pay-summary">
          {u.items.map((i) => <Pair key={i.id} k={i.name} v={money(i.total_cents)} />)}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm }}>
            <Text style={[type.body, { fontFamily: font.semi }]}>Total, HST included</Text><Text style={[type.body, { fontFamily: font.semi }]}>{money(u.total_cents)}</Text>
          </View>
        </Section>
        {u.card_on ? <Section title="Card" testID="addon-pay-card">
          <Button label={`Pay ${money(u.total_cents)} on carmacars.ca`} testID="addon-pay-submit" onPress={() => void openSite(`/account/bookings/${number}/addons/pay`, config?.site_url)} />
          <Small style={{ marginTop: space.sm }}>Charged now for the add-ons listed. This card is not kept for later charges.</Small>
        </Section> : <PayOffline email={u.offline?.email ?? null} directDeposit={u.offline?.direct_deposit} reference={number} amount={money(u.total_cents)} testID="addon-pay-offline" />}
      </>}
    </Screen>
  );
}
