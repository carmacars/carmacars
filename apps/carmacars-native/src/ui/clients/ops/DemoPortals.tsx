// Mirrors web/src/features/demo/DemoPortals.tsx (DemoRenter, DemoOwner).
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Appear, Badge, Button, Card, Chip, H3, Notice, Pair, Row, Small, Wrap } from '@/ui/kit';
import { color, font, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { DEMO_BOOKING as B, DEMO_STATEMENT as S, OWNER_STAGES, RENTER_STAGES, ownerTrack, renterTrack } from './_web';
import { money } from './_kit';
import { Countdown } from './_steps';
import { Milestones } from '../booking/changes';

// r50 hotfix 2: the demo renter and owner portals for staff. Made-up data in the portals' own pieces, one stage at a time.
// Every button here only says what it would do: nothing is read from or written to the database, nothing is sent.

function Banner({ who }: { who: string }) {
  return <View testID="demo-banner" accessibilityRole="summary" style={{ backgroundColor: color.warnSoft, borderRadius: 10, padding: space.md, gap: 2 }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>Demo {who} portal</Text><Text style={type.small}>Made-up data. Nothing you press here sends, charges or saves anything.</Text></View>;
}

function Stages({ list, at, set, testID }: { list: Array<{ key: string; label: string }>; at: number; set: (i: number) => void; testID: string }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} testID={testID} contentContainerStyle={{ gap: space.sm }}>
      {list.map((s, i) => <Chip key={s.key} label={`${i + 1}. ${s.label}`} on={i === at} onPress={() => set(i)} testID={`${testID}-${s.key}`} />)}
    </ScrollView>
  );
}

const Eyebrow = ({ children }: { children: string }) => <Text style={type.eyebrow}>{children}</Text>;

export const DemoRenter: ClientComp = ({ ctx }) => {
  const [at, setAt] = useState(3);
  const [said, setSaid] = useState<string | null>(null);
  // the demo's clock: the moment the screen opened (a fixed pickup to count down to)
  const [opened] = useState(() => new Date().getTime());
  const st = RENTER_STAGES[at]!;
  const total = B.rentalCents + B.feesCents + B.hstCents;
  const paid = ['confirmed', 'on_rent', 'returned', 'closed'].includes(st.status);
  const pickupAt = new Date(opened + (st.key === 'pickup' ? 3 * 3600e3 : 3 * 86400e3)).toISOString();
  const pretend = (label: string) => <Button label={label} variant="outline" onPress={() => setSaid(`Demo: "${label}" would open here. Nothing was sent or saved.`)} />;
  return (
    <View testID="demo-renter" accessibilityLabel={`Stage ${st.key}`} style={{ gap: space.lg }}>
      <Banner who="renter" />
      <Stages list={RENTER_STAGES} at={at} set={(i) => { setAt(i); setSaid(null); }} testID="demo-renter-stage" />
      <Card>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}><Eyebrow>{B.number}</Eyebrow><H3>{B.car}</H3><Small>{B.colour}, {B.days} days</Small></View>
          <Badge label={st.badge} />
        </Row>
        <View style={{ marginTop: space.md, gap: space.xs }}>
          <Eyebrow>Do this next</Eyebrow><Text style={type.h3}>{st.next.title}</Text><Text style={type.small}>{st.next.note}</Text>
          {pretend(st.next.cta)}
        </View>
        {said ? <Appear><View testID="demo-said"><Notice>{said}</Notice></View></Appear> : null}
      </Card>
      {['confirmed', 'pickup'].includes(st.key) ? <Countdown key={st.key} until={pickupAt} place={B.place} testID="demo-countdown" /> : null}
      <Card><Milestones key={st.key} p={{ steps: renterTrack(at), storageKey: `demo-renter-${st.key}`, testId: 'demo-renter-steps', label: `Steps for booking ${B.number}`, finish: 'Trip complete' }} ctx={ctx} /></Card>
      <Card>
        <H3>Money</H3>
        <Pair k={`Rental, ${B.days} days`} v={money(B.rentalCents)} />
        <Pair k="Fees" v={money(B.feesCents)} />
        <Pair k="HST" v={money(B.hstCents)} />
        <Pair k={paid ? 'Paid' : 'Due at booking'} v={money(total)} strong />
        <Pair k="Deposit (a hold, released after the return)" v={money(B.depositCents)} />
      </Card>
      <Card>
        <H3>What the renter gets at this stage</H3>
        <View testID="demo-renter-notices" style={{ gap: space.xs, marginVertical: space.sm }}>{st.notices.map((n) => <Text key={n} style={type.small}>{`• ${n}`}</Text>)}</View>
        <Wrap>{['Message us', 'Add a driver', 'Documents'].map((l) => <Button key={l} label={l} variant="outline" onPress={() => setSaid(`Demo: "${l}" would open here. Nothing was sent or saved.`)} />)}</Wrap>
      </Card>
    </View>
  );
};

export const DemoOwner: ClientComp = ({ ctx }) => {
  const [at, setAt] = useState(3);
  const [said, setSaid] = useState<string | null>(null);
  const stages = [...OWNER_STAGES.map((s) => ({ key: s.key, label: s.label })), { key: 'earning', label: 'Earning' }];
  const cur = OWNER_STAGES[at];
  const pretend = (label: string) => <Button label={label} variant="outline" onPress={() => setSaid(`Demo: "${label}" would open here. Nothing was sent or saved.`)} />;
  return (
    <View testID="demo-owner" accessibilityLabel={`Stage ${stages[at]!.key}`} style={{ gap: space.lg }}>
      <Banner who="owner" />
      <Stages list={stages} at={at} set={(i) => { setAt(i); setSaid(null); }} testID="demo-owner-stage" />
      <Card>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}><Eyebrow>Owner: Sam Example</Eyebrow><H3>2023 Tesla Model 3</H3><Small>Managed plan</Small></View>
          <Badge label={cur ? cur.label : 'Live'} />
        </Row>
        {cur ? (
          <View style={{ marginTop: space.md, gap: space.xs }}>
            <Eyebrow>{['registration', 'fleet_policy'].includes(cur.key) ? 'With CarmaCars' : 'Your turn'}</Eyebrow><Text style={type.h3}>{cur.label}</Text>
            <Text style={type.body}>{cur.owner}</Text><Small>Staff: {cur.staff} Expected: {cur.expected}.</Small>{pretend('Do it now')}
          </View>
        ) : (
          <View style={{ marginTop: space.md, gap: space.xs }}>
            <Eyebrow>This month</Eyebrow><Text style={type.h3}>{S.days} days rented, {S.occupancy}% of the month</Text><Text style={type.body}>Your payout lands on the 15th.</Text>{pretend('See the statement')}
          </View>
        )}
        {said ? <Appear><View testID="demo-said"><Notice>{said}</Notice></View></Appear> : null}
      </Card>
      <Card><Milestones key={at} p={{ steps: ownerTrack(at), storageKey: `demo-owner-${at}`, testId: 'demo-owner-steps', label: 'Onboarding steps of the 2023 Tesla Model 3', finish: 'Listed and earning' }} ctx={ctx} /></Card>
      {!cur ? (
        <Card testID="demo-owner-statement">
          <H3>{S.month} statement</H3>
          <Pair k="Rental revenue" v={money(S.grossCents)} />
          <Pair k="CarmaCars share (30%)" v={`-${money(S.shareCents)}`} />
          <Pair k="Insurance" v={`-${money(S.insuranceCents)}`} />
          <Pair k="Tracker" v={`-${money(S.trackerCents)}`} />
          <Pair k="Your payout" v={money(S.payoutCents)} strong />
        </Card>
      ) : null}
    </View>
  );
};
