import { useState } from 'react';
import { Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { color, font, space, type, TITLE } from '@/theme';
import { Appear, Busy, Button, Chip, Field, Notice, P, Row, Screen, Small, Wrap } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { WhenField } from '@/ui/inputs';
import { Dl, PriceLines, Section, Timer, useGo } from '@/ui/renter/parts';
import { forgetTrip, useView } from '@/ui/renter/load';
import { moneyOf, torontoInstant, whenTo } from '@/logic/renter/shared';
import { RenterTop } from '@/ui/account/top';
import { useKept } from '@/ui/use-kept';


// Review the offer (the site's /account/bookings/[number]/offer): the version, what changed, the trip, the price, the
// time left and the rule that an offer does not hold the car; then approve (the licence first), ask for a change or decline.
const REASONS = ['I found another car', 'The price', 'My dates changed', 'Other'];

export default function Offer() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api } = useApp();
  const router = useRouter();
  const go = useGo();
  const v = useView('renter.offer', number);
  const approve = useAct(); const change = useAct(); const decline = useAct(); const reopen = useAct();
  const [open, setOpen] = useState<'' | 'change' | 'decline'>('');
  const version = v.data?.version ?? 0;
  const [note, setNote, dropNote] = useKept(`offer-note.${number}.${version}`, '');
  const [reason, setReason, dropReason] = useKept(`offer-why.${number}.${version}`, REASONS[0]!);
  const [changed, setChanged] = useState(false);
  const [reopened, setReopened] = useState(false);
  const [day, setDay] = useState(''); const [time, setTime] = useState('');
  if (v.loading) return <Screen grouped><Busy label="Loading your offer" /></Screen>;
  if (!v.data) return <TripFailed v={v} message="The offer could not be loaded." />;
  const o = v.data;
  const back = <Button label="Back to the booking" onPress={() => router.replace(`/trip/${number}` as never)} />;
  if (!o.open && o.closed) return (
    <Screen grouped testID="offer-closed">
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <Text accessibilityRole="header" style={TITLE}>{o.closed.title}</Text>
      <Section>
        <P>{o.closed.text}</P>
        {o.closed.reopen ? (reopened ? <Notice tone="ok">We’ve asked the team to reopen it. We’ll text you.</Notice> : (<>
          <Row style={{ alignItems: 'flex-start' }}>
            <WhenField label="New pickup time (optional)" mode="date" value={day} onChange={setDay} />
            <WhenField label="Time" mode="time" value={time} onChange={setTime} />
          </Row>
          {reopen.error ? <Notice tone="bad">{reopen.error}</Notice> : null}
          <Button label={reopen.busy ? 'Sending' : 'Ask to reopen this offer'} busy={!!reopen.busy} testID="ask-reopen-send"
            onPress={() => void reopen.act('reopen', () => api.call('renter.reopen', { params: { number }, body: { pickup: day ? torontoInstant(day, time || '10:00') : undefined } })).then((r) => { if (r.ok) setReopened(true); })} />
        </>)) : null}
        {back}
      </Section>
    </Screen>
  );
  const done = () => { forgetTrip(); v.reload(); };
  return (
    <Screen grouped testID="offer" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <RenterTop />
      {o.expires_at ? <Timer until={o.expires_at} label={`Offer open until ${whenTo(o.expires_at)}`} /> : null}
      <Appear>
        <Text style={[type.eyebrow, { color: color.red }]}>Offer, version {o.version}</Text>
        <Text accessibilityRole="header" style={[type.h1, { marginTop: space.xs }]}>{o.title}</Text>
      </Appear>
      <Notice><Text style={type.body}><Text style={{ fontFamily: font.semi }}>This offer does not hold the car until you approve it.</Text> Once you approve, the car is booked for you; you then sign and pay before pickup. If someone else approves it first, we will offer you another.</Text></Notice>
      {o.message ? <Section title="Message from our team"><P>{o.message}</P></Section> : null}
      {o.changes ? <Section title={o.changes.title} testID="offer-changes">
        {o.changes.rows.map((c) => <Row key={c.label} style={{ justifyContent: 'space-between', paddingVertical: 4, alignItems: 'flex-start' }}><Small>{c.label}</Small>
          <Text style={[type.body, { flexShrink: 1, textAlign: 'right' }]}><Text style={{ textDecorationLine: 'line-through', color: color.muted }}>{c.before}</Text>{'  '}<Text style={{ color: color.ink, fontFamily: font.semi }}>{c.after}</Text></Text></Row>)}
        {o.changes.substituted ? <Small>We offer a similar car because the one you asked for is not available.</Small> : null}
      </Section> : null}
      {o.licence_missing?.length ? <Section title="Upload your driver’s licence" next testID="licence-needed">
        <P>Before you accept the offer: the front and back of your licence and a selfie holding it.</P>
        <Small>Still needed: {o.licence_missing.join(', ')}.</Small>
        <Button label="Upload your licence" onPress={() => go(`/account/bookings/${number}/verify`)} style={{ marginTop: space.sm }} />
      </Section> : null}
      <Section title="Trip"><Dl rows={o.trip} /></Section>
      <Section title="If you cancel">
        {o.cancel.non_refundable ? <P>This booking is non-refundable once confirmed.</P> : <>{o.cancel.tiers.map((t) => <Text key={t} style={type.body}>{t}</Text>)}
          <Button label="Cancellation policy" variant="text" onPress={() => go('/cancellation-policy')} /></>}
      </Section>
      <Section title="Price">
        <PriceLines p={o.price} />
        <Appear style={{ marginTop: space.lg }}>
          {approve.error ? <Notice tone="bad" title="Not approved">{approve.error}</Notice> : null}
          {o.licence_missing?.length ? <Button label="Upload your licence to accept" onPress={() => go(`/account/bookings/${number}/verify`)} testID="offer-licence-first" />
            : <Button label={approve.busy ? 'Preparing your agreement' : 'Approve and continue'} busy={!!approve.busy} testID="accept"
              onPress={() => void approve.act('approve', () => api.call('trip.offer', { params: { number }, body: { action: 'approve', version: o.version, note: undefined } })).then((r) => {
                if (!r.ok) { v.reload(); return; }
                forgetTrip(); router.replace(`/trip/${number}/pay` as never);
              })} />}
          <Button label="Ask for a change" variant="outline" onPress={() => setOpen(open === 'change' ? '' : 'change')} />
          {open === 'change' ? <Appear>{changed ? <Notice tone="ok">Sent. We will look at it and send you a new offer.</Notice> : (<>
            <Field label="What should we change?" value={note} onChangeText={setNote} multiline maxLength={500} error={change.error} help="10 to 500 characters. For example, other dates or another car." />
            <Button label={change.busy ? 'Sending' : 'Send request'} busy={!!change.busy} onPress={() => void change.act('change', () => api.call('trip.offer', { params: { number }, body: { action: 'change', version: undefined, note } })).then((r) => { if (r.ok) { dropNote(); setChanged(true); done(); } })} />
          </>)}</Appear> : null}
          <Button label="Decline offer" variant="outline" onPress={() => setOpen(open === 'decline' ? '' : 'decline')} />
          {open === 'decline' ? <Appear>
            <Text style={[type.label, { marginBottom: space.xs }]}>Why are you declining?</Text>
            <Wrap style={{ marginBottom: space.md }}>{REASONS.map((r) => <Chip key={r} label={r} on={reason === r} onPress={() => setReason(r)} />)}</Wrap>
            {decline.error ? <Notice tone="bad">{decline.error}</Notice> : null}
            <Button label={decline.busy ? 'Declining' : 'Decline this offer'} busy={!!decline.busy} onPress={() => void decline.act('decline', () => api.call('trip.offer', { params: { number }, body: { action: 'decline', version: undefined, note: reason } })).then((r) => { if (r.ok) { dropReason(); done(); router.replace(`/trip/${number}` as never); } })} />
          </Appear> : null}
        </Appear>
      </Section>
    </Screen>
  );
}
