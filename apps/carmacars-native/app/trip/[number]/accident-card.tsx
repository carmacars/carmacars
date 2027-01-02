import { Linking, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { color, font, radius, space, type, TITLE } from '@/theme';
import { Busy, P, Pair, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { keep } from '@/logic/keep';
import { Section } from '@/ui/renter/parts';
import { useView } from '@/ui/renter/load';

// The accident card of this booking (the site's /account/bookings/[number]/accident-card, migration 0910): what to do
// after an accident and the coverage this booking uses, never the fleet policy. On the phone it is the card itself.
export default function AccidentCard() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const v = useView('renter.accident', number);
  if (v.loading) return <Screen grouped><Busy /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const d = v.data;
  return (
    <Screen grouped testID="renter-accident-card">
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <Text accessibilityRole="header" style={TITLE}>Accident card</Text>
      <P>Keep it in the glovebox or on your phone. Print it on Letter paper and cut along the corner marks.</P>
      <View style={{ borderRadius: radius.lg, borderWidth: 2, borderColor: color.ink, backgroundColor: color.white, overflow: 'hidden', marginBottom: space.lg }} testID="accident-card">
        <View style={{ backgroundColor: color.black, padding: space.md }}>
          <Text style={[type.h3, { color: color.white }]}>{d.company}</Text>
          <Text style={[type.small, { color: color.line }]}><Text style={{ fontFamily: font.semi }}>{d.car}</Text> · Plate {d.plate} · Booking {keep(number)}</Text>
        </View>
        <View style={{ padding: space.md }}>
          <Text style={[type.h3, { marginBottom: space.xs }]}>After an accident</Text>
          {d.steps.map((s, i) => <Text key={s} style={[type.body, { marginBottom: 2 }]}>{i + 1}. {keep(s)}</Text>)}
        </View>
      </View>
      <Section title={d.coverage.title} testID="accident-card-coverage">
        {d.coverage.waiting ? <Small>(waiting for our check)</Small> : null}
        <P>{d.coverage.lead}</P>
        {d.coverage.rows.map(([k, val]) => /^https:\/\//.test(val)
          ? <Pair key={k} k={k} v={val.replace(/^https:\/\/(www\.)?/, '')} />
          : <Pair key={k} k={k} v={val} />)}
        {d.coverage.rows.filter(([, val]) => /^https:\/\//.test(val)).map(([k, val]) => <Text key={`${k}-l`} accessibilityRole="link" onPress={() => void Linking.openURL(val)} style={[type.body, { color: color.red }]}>Open the claim page</Text>)}
        {d.renter ? <Small style={{ marginTop: space.sm }}>Renter: {d.renter}. VIN {d.vin ?? 'n/a'}</Small> : null}
      </Section>
    </Screen>
  );
}
