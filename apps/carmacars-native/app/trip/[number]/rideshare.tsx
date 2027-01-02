import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { color, font, radius, space, type, TITLE } from '@/theme';
import { Appear, Busy, Button, Chip, Field, Notice, P, Pair, Screen, Small, Wrap } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { Section, useGo } from '@/ui/renter/parts';
import { forgetTrip, useView } from '@/ui/renter/load';
import { RIDESHARE_PLATFORMS, rideshareProblem, type RidesharePlatform, type RideshareView } from '@/logic/renter/shared';

// Rideshare and delivery documents (the site's /account/bookings/[number]/rideshare): pick the platforms, then the
// agreement copy, the coverage letter and the vehicle letter, on the company letterhead. Our team is told.
function Letter({ l }: { l: RideshareView['letters'][number] }) {
  return (
    <View testID={`rideshare-letter-${l.kind}`} style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.lg, padding: space.md, marginBottom: space.lg, backgroundColor: color.white }}>
      {l.head.map((x, i) => <Text key={x} selectable style={i === 0 ? [type.h3] : [type.small, { color: color.muted }]}>{x}</Text>)}
      <Text selectable style={[type.body, { marginTop: space.md }]}>{l.greeting}</Text>
      <Text selectable accessibilityRole="header" style={[type.h3, { marginVertical: space.sm }]}>{l.title}</Text>
      {l.paragraphs.map((p) => <Text key={p} selectable style={[type.body, { marginBottom: space.sm }]}>{p}</Text>)}
      {l.rows.map(([k, v]) => <Pair key={k} k={k} v={v} />)}
      <View style={{ marginTop: space.md }}>{l.signoff.map((x, i) => <Text key={x} selectable style={[type.body, i === 0 ? { fontFamily: font.semi } : null]}>{x}</Text>)}</View>
    </View>
  );
}

export default function Rideshare() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api } = useApp();
  const go = useGo();
  const v = useView('renter.rideshare', number);
  const a = useAct();
  const [picked, setPicked] = useState<RidesharePlatform[]>([]);
  const [other, setOther] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState(false);
  if (v.loading) return <Screen grouped><Busy /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const f = v.data;
  const toggle = (k: RidesharePlatform) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const make = () => {
    const p = rideshareProblem(picked, other); setProblem(p); if (p) return;
    void a.act('make', () => api.call('renter.rideshareMake', { params: { number }, body: { platforms: picked, other } })).then((r) => { if (r.ok) { setMade(true); forgetTrip(); v.reload(); } });
  };
  return (
    <Screen grouped testID="renter-rideshare" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <Text accessibilityRole="header" style={TITLE}>Rideshare and delivery documents</Text>
      {!f.shown ? <P style={{ color: color.muted }}>These documents are made for a booked trip, from the offer you accepted until the return.</P> : <>
        <Section>
          <Small style={{ marginBottom: space.sm }}>{f.waitNote}</Small>
          <Small>Driving for a rideshare or delivery platform with this car? Pick the platforms and we make the documents they usually ask for: a copy of your rental agreement, a proof of insurance and coverage letter, and a vehicle registration letter. Check each platform’s own vehicle rules too.</Small>
          {f.open ? <View testID="rideshare-form" style={{ marginTop: space.md }}>
            <Text style={[type.label, { marginBottom: space.xs }]}>Which platforms?</Text>
            <Wrap style={{ marginBottom: space.md }}>{RIDESHARE_PLATFORMS.map(([k, l]) => <Chip key={k} label={l} on={picked.includes(k)} onPress={() => toggle(k)} testID={`rideshare-${k}`} />)}</Wrap>
            {picked.includes('other') ? <Field label="The other platform" maxLength={80} value={other} onChangeText={setOther} testID="rideshare-other-name" /> : null}
            {problem || a.error ? <Notice tone="warn">{problem ?? a.error}</Notice> : null}
            {made ? <Appear><Notice tone="ok">Your request is in. The letters are below. The insurance slip and the safety certificate take 2 to 12 hours: we email you when they are ready.</Notice></Appear> : null}
            <Button label={a.busy ? 'Making them' : 'Make my documents'} busy={!!a.busy} onPress={make} testID="rideshare-make" />
          </View> : null}
        </Section>
        {f.letters.length > 0 ? <>
          <Section title="Your documents" testID="rideshare-docs">
            {f.requests.map((r) => <View key={r.id} testID="rideshare-request" style={{ marginBottom: space.md }}>
              <Text style={[type.body, { fontFamily: font.semi }]}>{r.labels}</Text>
              {r.ready ? r.files.map((x) => <Button key={x.id} variant="outline" label={x.label} testID="rideshare-file" onPress={() => go(`/account/documents/${x.document_id}`)} />)
                : <Notice tone="warn">Our team is making the insurance slip and the safety certificate. {f.waitNote}</Notice>}
            </View>)}
            {f.agreement_doc ? <Button variant="outline" label="Rental agreement (copy)" testID="rideshare-agreement" onPress={() => go(`/account/documents/${f.agreement_doc}`)} />
              : <P>Rental agreement: ready once you sign it</P>}
            <P>Proof of insurance and coverage letter (below)</P>
            <P>Vehicle registration and ownership letter (below)</P>
          </Section>
          {f.letters.map((l) => <Letter key={l.kind} l={l} />)}
        </> : null}
      </>}
    </Screen>
  );
}
