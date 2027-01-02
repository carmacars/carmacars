import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { color, space, type, TITLE } from '@/theme';
import { Appear, Busy, Button, Chip, Field, Notice, P, Screen, Small, Wrap } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { Section } from '@/ui/renter/parts';
import { forgetTrip, useView } from '@/ui/renter/load';
import type { CheckinVisitView } from '@/logic/renter/shared';

// The monthly check-in visit (the site's /account/bookings/[number]/check-in, release 50): the next visit, why it
// helps, then a time at the office by day or "By request". A booked time can be moved or taken back.
function PickTime({ number, s, onDone }: { number: string; s: CheckinVisitView; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [mode, setMode] = useState<'office' | 'request'>(s.place);
  const [pick, setPick] = useState<string | null>(null);
  const [note, setNote] = useState(s.note);
  const [done, setDone] = useState(false);
  const send = (body: { slot_at?: string; place?: 'office' | 'request'; note?: string; cancel?: boolean }) =>
    void a.act('book', () => api.call('renter.checkinBook', { params: { number }, body: { slot_at: body.slot_at, place: body.place, note: body.note, cancel: body.cancel } })).then((r) => { if (r.ok) { setPick(null); setDone(true); onDone(); } });
  return (
    <View testID="checkin-pick-time">
      {s.booked ? <Section title="Booked" testID="checkin-booked">
        <P>{s.booked.text}</P>
        <Button variant="ghost" label="Take the time back" disabled={!!a.busy} onPress={() => send({ cancel: true })} testID="checkin-cancel" />
        <Small>To move it, pick another time below.</Small>
      </Section> : null}
      <View accessibilityRole="radiogroup" accessibilityLabel="Where" style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
        <Chip label="At our office" on={mode === 'office'} onPress={() => setMode('office')} testID="checkin-mode-office" />
        <Chip label="By request" on={mode === 'request'} onPress={() => setMode('request')} testID="checkin-mode-request" />
      </View>
      {mode === 'office' ? (s.days.length === 0 ? <P style={{ color: color.muted }}>No office times are open right now. Choose By request and tell us what suits you.</P> : (
        <View testID="checkin-slots">
          {s.days.map((d) => (
            <View key={d.day} style={{ marginBottom: space.md }}>
              <Text style={[type.label, { marginBottom: space.xs }]}>{d.title}</Text>
              <Wrap>{d.slots.map((x) => <Chip key={x.at} label={x.label} on={pick === x.at} onPress={() => setPick(x.at)} testID="checkin-slot" />)}</Wrap>
            </View>))}
          <Button label={a.busy ? 'Booking' : 'Book this time'} busy={!!a.busy} disabled={!pick} hint={!pick ? 'Pick a time first.' : undefined} onPress={() => pick && send({ slot_at: pick, place: 'office' })} testID="checkin-book" />
        </View>)
      ) : (
        <View testID="checkin-request">
          <Field label="When and where suits you" multiline maxLength={500} value={note} onChangeText={setNote} placeholder="For example: weekday evenings, near Yonge and Eglinton" testID="checkin-note" />
          <Button label={a.busy ? 'Sending' : 'Send my request'} busy={!!a.busy} disabled={note.trim().length < 3} hint={note.trim().length < 3 ? 'Write when suits you first.' : undefined} onPress={() => send({ place: 'request', note })} testID="checkin-request-send" />
        </View>
      )}
      {a.error ? <Notice tone="warn">{a.error}</Notice> : null}
      {done && !a.error ? <Appear><Notice tone="ok">Thank you. Our team is told; see you then.</Notice></Appear> : null}
    </View>
  );
}

export default function CheckinVisit() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const v = useView('renter.checkinVisit', number);
  if (v.loading) return <Screen grouped><Busy /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const s = v.data;
  return (
    <Screen grouped testID="renter-checkin" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <Text accessibilityRole="header" style={TITLE}>Check-in visit</Text>
      {!s.on ? <P style={{ color: color.muted }}>This rental has no check-in visits. They are for rentals of about a month or longer.</P> : <>
        <Section testID="checkin-line">
          {s.line ? <Text style={[type.h3, { marginBottom: space.sm }]}>{s.line}</Text> : null}
          <Small>About once a month we take a quick look at the car with you, about 15 minutes. It keeps the car in top shape and lets us catch maintenance early (oil, tires, brakes), before it becomes a problem on the road. It is free: there is nothing to pay, and it is a suggestion, not a requirement.</Small>
        </Section>
        {s.open ? <PickTime key={JSON.stringify(s.booked)} number={number} s={s} onDone={() => { forgetTrip(); v.reload(); }} />
          : <P style={{ color: color.muted }}>You can pick a time once the visit is close: we send you a reminder a few days before.</P>}
      </>}
    </Screen>
  );
}
