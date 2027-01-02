import { stop } from '@/logic/stop';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Redirect, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import type { SignStage } from '@/logic/esign';
import { clock, moneyOf, timeSlots, torontoInstant, whenTo, type ChangeView } from '@/logic/renter/shared';
import { color, font, space, type, TITLE } from '@/theme';
import { Appear, Busy, Button, Check, Field, Notice, P, Pair, Row, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { WhenField } from '@/ui/inputs';
import { Section, Timer } from '@/ui/renter/parts';
import { Select } from '@/ui/renter/booking';
import { RenterTop } from '@/ui/account/top';
import { AgreementBlocks, type DocBlock } from '@/ui/owner-docs';
import { EsignSteps, type EsignState } from '@/ui/renter/esign';
import { forgetTrip, useView } from '@/ui/renter/load';

// A change to a confirmed booking (the site's /account/bookings/[number]/change): a change we suggest, or one the
// renter asked for that we approved, is answered here (what changes, the money, the amendment to sign, then sign and
// pay any difference, or decline). Otherwise the renter asks for new dates and sees the difference first.
type Preview = { ok?: boolean; total_difference_cents: number; problems?: Array<{ message: string }>; message?: string; after?: { total_cents: number } };

// the site's DateTime (SelfService.tsx): the time is one of the half-hour slots
const SLOTS = timeSlots().map((t) => [t, clock(t)] as [string, string]);

function Ask({ number, a: ask }: { number: string; a: NonNullable<ChangeView['ask']> }) {
  const { api } = useApp();
  const [v, setV] = useState({ pd: ask.pickup_date, pt: ask.pickup_time, rd: ask.return_date, rt: ask.return_time });
  const [note, setNote] = useState('');
  const [p, setP] = useState<Preview | null>(null);
  const [sent, setSent] = useState(false);
  const prev = useAct(); const req = useAct();
  const changes = () => ({ pickup_at: torontoInstant(v.pd, v.pt), return_at: torontoInstant(v.rd, v.rt) });
  if (sent) return <Appear><Notice tone="ok" title="Change requested">We will price it and reply. Nothing changes until you agree.</Notice></Appear>;
  return (
    <View testID="change-form">
      <Text style={type.label}>New pickup</Text>
      <Row style={{ alignItems: 'flex-start' }}>
        <WhenField label="Date" mode="date" value={v.pd} onChange={(x) => { setV({ ...v, pd: x }); setP(null); }} />
        <View style={{ flex: 1 }}><Select label="Time" value={v.pt} options={SLOTS} onChange={(x) => { setV({ ...v, pt: x }); setP(null); }} /></View>
      </Row>
      <Text style={type.label}>New return</Text>
      <Row style={{ alignItems: 'flex-start' }}>
        <WhenField label="Date" mode="date" value={v.rd} min={v.pd} onChange={(x) => { setV({ ...v, rd: x }); setP(null); }} />
        <View style={{ flex: 1 }}><Select label="Time" value={v.rt} options={SLOTS} onChange={(x) => { setV({ ...v, rt: x }); setP(null); }} /></View>
      </Row>
      <Button variant="outline" label={prev.busy ? 'Pricing' : 'See the difference'} busy={!!prev.busy} testID="change-preview"
        onPress={() => void prev.act('preview', () => api.call('renter.changePreview', { params: { number }, body: changes() })).then((r) => { if (r.ok) setP(r.data as unknown as Preview); })} />
      {prev.error ? <Notice tone="bad">{prev.error}</Notice> : null}
      {p && (p.ok === false || p.problems?.length) ? <Notice tone="warn">{p.message ?? p.problems?.map((x) => x.message).join(' ')}</Notice> : null}
      {p && p.ok !== false ? <Appear>
        <Pair k="New total" v={moneyOf(p.after?.total_cents ?? 0, { cents: true })} />
        <Pair k={p.total_difference_cents >= 0 ? 'You would pay' : 'You would get back'} v={moneyOf(Math.abs(p.total_difference_cents), { cents: true })} strong />
        <Field label="Note (optional)" multiline maxLength={500} value={note} onChangeText={setNote} />
        {req.error ? <Notice tone="bad">{req.error}</Notice> : null}
        <Button label={req.busy ? 'Sending' : 'Ask to change dates'} busy={!!req.busy} testID="change-ask"
          onPress={() => void req.act('ask', () => api.call('renter.changeAsk', { params: { number }, body: { ...changes(), note } })).then((r) => { if (r.ok) { setSent(true); forgetTrip(); } })} />
      </Appear> : null}
    </View>
  );
}

function Answer({ number, x }: { number: string; x: NonNullable<ChangeView['answer']> }) {
  const { api } = useApp();
  const router = useRouter();
  const a = useAct(); const pay = useAct(); const d = useAct();
  const [agree, setAgree] = useState(false);
  const [s, setS] = useState<{ view: EsignState; stage: SignStage; path: string | null } | null>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  const [declining, setDeclining] = useState(false);
  const [gone, setGone] = useState(false);
  const [reason, setReason] = useState('');
  const back = <Button label="Back to the booking" onPress={() => router.replace(`/trip/${number}` as never)} />;
  const params = { number, id: x.request_id };
  if (gone) return <Appear><View testID="change-declined"><Text style={type.h3}>Change declined</Text><P>Your booking stays as it was. We let our team know.</P>{back}</View></Appear>;
  if (x.signed_unpaid) return (
    <View testID="change-pay-again">
      <P>You signed the amendment, but the payment did not go through, so your booking has not changed yet. {x.pay_line}</P>
      {pay.error ? <Notice tone="bad">{pay.error}</Notice> : null}
      <Button label={pay.busy ? 'Paying' : 'Pay and apply the change'} busy={!!pay.busy} testID="change-pay"
        onPress={() => void pay.act('pay', () => api.call('renter.changePay', { params })).then((r) => { if (r.ok) { forgetTrip(); router.replace(`/trip/${number}` as never); } })} />
    </View>
  );
  const accept = () => {
    const fe: Record<string, string> = {};
    if (!agree) fe.consents = 'Tick the statement to sign.';
    if (s?.stage !== 'ready') fe.signature = 'Finish the signing steps above.';
    setLocal(fe);
    if (Object.keys(fe).length || !s) return;
    void a.act('accept', () => api.call('renter.changeAccept', { params, body: { agree, stamp: x.stamp, session: s.view.id, drawnPath: s.view.signature === 'drawn' ? s.path ?? undefined : undefined } }))
      .then((r) => { if (r.ok) { forgetTrip(); router.replace(`/trip/${number}` as never); } });
  };
  const terms = [{ code: 'charges', title: 'The payment for this change', text: `${x.pay_line} I authorize it on my card on file.` }];
  return (
    <View>
      <Small>{x.pay_line}</Small>
      <EsignSteps legal={x.legal_name} blocks={[]} terms={terms} consentText={x.consents} readTitle="The amendment you sign" readLabel="I have read the amendment above" onState={setS}
        call={(body) => api.call('renter.changeEsign', { params, body: { op: body.op, session: body.session, channel: body.channel, code: body.code, step: body.step as never } })} />
      {local.signature ? <Text style={[type.small, { color: color.red }]}>{local.signature}</Text> : null}
      <Text style={[type.label, { marginTop: space.md }]}>Before you sign</Text>
      <Check label={x.statement} on={agree} onChange={(v) => { setAgree(v); setLocal((l) => ({ ...l, consents: '' })); }} error={local.consents || a.fieldErrors.consents} testID="amend-agree" />
      {a.error && !Object.keys(a.fieldErrors).length ? <Notice tone="bad">{a.error}</Notice> : null}
      <Button label={a.busy ? 'Signing' : 'Accept and sign'} busy={!!a.busy} onPress={accept} testID="change-accept" />
      {!declining ? <Button variant="outline" label="Decline this change" onPress={() => setDeclining(true)} testID="change-decline-open" /> : (
        <View style={{ marginTop: space.md }}>
          <Field label="Tell us why (optional)" multiline maxLength={500} value={reason} onChangeText={setReason} />
          {d.error ? <Notice tone="bad">{d.error}</Notice> : null}
          <Row>
            <Button label={d.busy ? 'Sending' : 'Decline the change'} busy={!!d.busy} testID="change-decline"
              onPress={() => { setGone(true); void d.act('decline', () => api.call('renter.changeDecline', { params, body: { reason } })).then((r) => { if (r.ok) forgetTrip(); else setGone(false); }); }} />
            <Button variant="ghost" label="Keep it open" onPress={() => setDeclining(false)} />
          </Row>
        </View>)}
    </View>
  );
}

export default function Change() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const v = useView('renter.change', number);
  if (v.loading) return <Screen grouped><Busy /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const c = v.data;
  const x = c.answer;
  return (
    <Screen grouped testID="renter-change" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <RenterTop />
      {x ? <>
        {x.accept_by && x.open ? <Timer until={x.accept_by} label="Time left to answer" /> : null}
        <Text style={[type.eyebrow, { color: color.red }]}>{x.kicker}</Text>
        <Text accessibilityRole="header" style={[type.h1, { marginTop: space.xs }]}>Review the change to your booking</Text>
        {x.reason ? <Text style={[type.lead, { marginVertical: space.sm }]} testID="change-reason">{x.reason}</Text> : null}
        {x.accept_by ? <P style={{ color: color.muted }}>Answer by <Text style={{ fontFamily: font.semi }}>{stop(whenTo(x.accept_by))}</Text> Until you accept, your booking stays as it is.</P> : null}
        <Section title="What changes" testID="change-rows">
          {x.rows.map((r) => (
            <View key={r.label} style={{ paddingVertical: space.xs, borderBottomWidth: 1, borderBottomColor: color.line }}>
              <Text style={type.small}>{r.label}</Text>
              <Text style={type.body}>Now: {r.before}</Text>
              <Text style={[type.body, { fontFamily: font.semi }]}>After: {r.after}</Text>
            </View>))}
          <Text style={[type.body, { marginTop: space.sm, fontFamily: font.semi }]} testID="change-money">{x.money}</Text>
        </Section>
        <Section title="The amendment you sign" testID="change-amendment"><AgreementBlocks blocks={x.blocks as DocBlock[]} /></Section>
        <Section title="Your answer">
          {x.open ? <Answer number={number} x={x} /> : <P>The time to answer has passed. Your booking stays as it was.</P>}
        </Section>
      </> : c.mode === 'none' ? <Redirect href={`/trip/${number}` as never} /> : <>
        <Text accessibilityRole="header" style={TITLE}>Ask to change dates</Text>
        <Section>
          {c.mode === 'asked' ? <P>You already asked for a change. We will answer soon; it is on the booking page.</P> : c.ask ? <Ask number={number} a={c.ask} /> : null}
        </Section>
      </>}
    </Screen>
  );
}
