import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { type, TITLE } from '@/theme';
import { Busy, Screen } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { Section } from '@/ui/renter/parts';
import { TipPicker } from '@/ui/renter/money';
import { forgetTrip, useView } from '@/ui/renter/load';
import { RenterTop } from '@/ui/account/top';


// Thank the team (the site's /account/bookings/[number]/tip, the after-trip link): the tip chooser, or why it is off.
export default function Tip() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const v = useView('renter.tip', number);
  if (v.loading) return <Screen grouped><Busy /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  return (
    <Screen grouped testID="tip" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <RenterTop />
      <Text accessibilityRole="header" style={TITLE}>Thank the team</Text>
      {v.data.tips ? <TipPicker number={number} options={v.data.tips} source="link" onDone={() => { forgetTrip(); v.reload(); }} />
        : <Section testID="tip-off"><Text style={type.body}>A tip cannot be added to this booking. Thank you all the same!</Text></Section>}
    </Screen>
  );
}
