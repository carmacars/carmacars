import { stop } from '@/logic/stop';
import { Text, View } from 'react-native';
import { Redirect, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { openSite } from '@/native';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Busy, Button, Field, H2, Notice, P, Row, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { ChecklistProgress, Strip, PriceLines, Section, StepHead, Tick, Vh, useGo } from '@/ui/renter/parts';
import { DetailsForm } from '@/ui/renter/booking';
import { RenterTop } from '@/ui/account/top';
import { EtransferBox, TipPicker } from '@/ui/renter/money';
import { forgetTrip, useView } from '@/ui/renter/load';
import { GiftBox } from '@/ui/renter/gift';
import { useState } from 'react';
import { money } from '@/logic/format';
import type { GiftState } from '@/logic/renter/shared';
import { payByCard as cardSheet } from '@/ui/card-pay';
import { Radio } from '@/ui/account/parts';
import { PAY_FORM } from '../../../../../web/src/features/app-words/owner-money.ts';

// Sign and pay (the site's /account/bookings/[number]/checkout): what is left, the steps, 1. Sign (the signed card, or
// the signing screen), then 2. Pay: locked until signed, the e-Transfer box when card payments are off, the agreed
// offline way, or the card. The card goes into Airwallex's own native card sheet (src/ui/card-pay.ts, REQ-741/844): the card
// number never touches the app's code or our server. Then the tip.
export default function Pay() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api, config } = useApp();
  const router = useRouter();
  const go = useGo();
  const v = useView('renter.checkout', number);
  const { busy, error, act, setError } = useAct();
  const [gift, setGift] = useState<GiftState | null>(null);
  const [cardMsg, setCardMsg] = useState<string | null>(null);
  // REQ-1475: the card was approved and our recording failed: the card button stays off
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [asking, setAsking] = useState<'credit' | 'debit' | 'e_transfer' | null>(null);
  if (v.loading) return <Screen grouped><Busy label="Opening sign and pay" /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const c = v.data;
  // REQ-1116: nothing to sign or pay here (a balance added later is paid from the booking): the site opens the booking
  if (c.step === 'none' || c.step === 'offer') return <Redirect href={`/trip/${number}` as never} />;
  const g = gift ?? c.gift;
  const covered = !!g && g.applied_cents > 0 && g.card_due_cents <= 0;
  const c$ = (x: number) => { const m = money(x); return !m || /\.\d\d$/.test(m) ? m : `${m}.00`; };
  const again = () => { forgetTrip(); v.reload(); };
  // REQ-1107: How you pay (credit card, debit card, e-Transfer), the site's PayChoice; the box below follows it
  const ask = c.pay_choice?.options.find((o) => o.method === asking)?.confirm;
  const choose = async (method: 'credit' | 'debit' | 'e_transfer', agreed = false) => {
    if (!c.pay_choice || (method === c.pay_choice.state.choice && c.pay_choice.state.chosen)) return;
    // REQ-1424: a way that changes the coverage is explained first
    if (!agreed && c.pay_choice.options.find((o) => o.method === method)?.confirm) { setAsking(method); return; }
    setAsking(null);
    const r = await act('choice', () => api.call('trip.payChoose', { params: { number }, body: { method, to_plan: agreed, shown_total_cents: agreed ? c.pay_choice?.options.find((o) => o.method === method)?.confirm?.total_cents : undefined } }));
    if (r.ok) again();
  };
  const many = c.steps.length > 1;
  // the card: the server starts the payment (its own checks: signed, licence, email), Airwallex's sheet takes the card, then the
  // server reads the payment again from Airwallex and confirms the booking (trip.payFinish, the site's finalizePayment)
  const payByCard = async () => {
    setCardMsg(null);
    const r = await act('card', () => api.call('trip.payStart', { params: { number } }));
    if (!r.ok) return;
    const s = r.data as { provider: string; intentId: string; clientSecret: string; amountCents: number; coverageNetwork: { label: string } | null };
    if (s.provider !== 'airwallex') { await openSite(`/account/bookings/${number}/checkout#pay`, config?.site_url); again(); return; }
    const done = await cardSheet(s.clientSecret, s.amountCents, config?.card_wallets);
    if (done.kind === 'cancelled') return;
    if (done.kind === 'site') { await openSite(`/account/bookings/${number}/checkout#pay`, config?.site_url); again(); return; }
    if (done.kind === 'error') { setCardMsg(done.message); again(); return; }
    if (done.kind === 'processing') { setCardMsg('Your payment is processing. We will email you when it clears.'); again(); return; }
    const f = await act('card', () => api.call('trip.payFinish', { params: { number }, body: { intentId: done.intentId } }));
    if (!f.ok) { setError(null); setUnconfirmed(true); setCardMsg(PAY_FORM.unconfirmed); again(); return; }
    const d = f.data as { ok: boolean; status?: string; message?: string };
    if (d?.ok) { router.replace(`/trip/${number}?paid=1` as never); return; }
    setCardMsg(d?.message ?? 'Your payment is processing. We will email you when it clears.');
    again();
  };

  return (
    <Screen grouped testID="pay" onRefresh={again} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${c.number}` }} />
      <RenterTop />
      <StepHead kicker={c.kicker} title={c.title} meta={c.head.meta} photo={c.head.photo} />
      {c.words ? (
        <Appear><View style={st.left} testID="sign-pay-left">
          <Text style={type.h3}>{c.words.title}</Text>
          <P style={{ marginTop: space.xs }}>{c.words.left}</P>
          {many ? <ChecklistProgress done={c.steps.filter((x) => x.state === 'done').length} total={c.steps.length} label="Sign and pay" testID="sign-pay-progress" /> : null}
          {many ? <View testID="sign-pay-steps" accessibilityLabel="Steps" style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
            {c.steps.map((x, i) => (
              <Row key={x.label} style={[st.pill, x.state === 'now' && { borderColor: color.red }]}>
                <View style={[st.dot, x.state === 'done' && { backgroundColor: color.ok, borderColor: color.ok }, x.state === 'now' && { borderColor: color.red }]}>
                  {x.state === 'done' ? <Tick /> : <Text style={[type.label, { color: x.state === 'now' ? color.red : color.muted }]}>{i + 1}</Text>}
                </View>
                <Text style={[type.body, { color: x.state === 'next' ? color.muted : color.ink, fontFamily: x.state === 'now' ? font.semi : undefined, flexShrink: 1 }]}>{x.label}{x.state === 'done' ? <Vh> (done)</Vh> : null}</Text>
              </Row>
            ))}
          </View> : null}
        </View></Appear>
      ) : null}
      {c.signed_at && c.paying ? <Notice tone="ok">Signed. Now pay {c.due} below to confirm your booking.</Notice> : null}
      {c.paying && c.before_pickup.length ? (
        <Notice tone="warn" title="Upload before pickup">
          <P>{c.before_pickup.join(', ')}. You can pay now; we check them before handing over the car.</P>
          <Button label="Upload now" variant="outline" onPress={() => router.push(`/trip/${number}/verify` as never)} testID="sign-pay-upload-now" />
        </Notice>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}

      <H2>{many ? '1. Sign' : 'Sign'}</H2>
      {c.step !== 'sign' ? (
        <Section testID="sign-pay-signed-card">
          <P><Text style={{ fontFamily: font.semi }}>{stop(`Signed${c.signed_at ? ` ${c.signed_at}` : ''}`)}</Text></P>
          {c.agreement_doc ? <Text style={[type.body, { color: color.red }]} onPress={() => go(`/account/documents/${c.agreement_doc}`)}>Your agreement (PDF)</Text> : null}
          {c.step === 'drivers' ? <P style={{ marginTop: space.sm }}>Waiting for {c.waiting.join(', ')} to sign: each has a signing link by email.</P> : null}
        </Section>
      ) : (
        <View testID="sign-pay-sign">
          {c.summary ? <Strip rows={c.summary} label="Summary" testID="sign-summary" /> : null}
          <Small style={{ marginVertical: space.sm }}>Car, dates or price not right? <Text style={{ color: color.red }} accessibilityRole="link" onPress={() => router.push(`/trip/${number}` as never)}>Message us from your booking</Text> before you sign.</Small>
          {c.details ? (<Section next testID="complete-details-box">
            <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.xs }]}>Complete your details</Text>
            <DetailsForm number={number} d={c.details} then="sign" onDone={again} />
          </Section>) : c.prepare ? <Section next title="Your agreement is not ready yet" testID="prepare-agreement"><P>We prepare it from your approved offer.</P>
            <Button label={busy === 'prepare' ? 'Preparing' : 'Prepare my agreement'} busy={busy === 'prepare'} onPress={() => void act('prepare', () => api.call('renter.agreementPrepare', { params: { number } })).then((r) => { if (r.ok) again(); })} testID="prepare-go" /></Section>
          : <Button label={c.sign?.button ?? (c.no_pay ? 'Sign the agreement' : `Sign, then pay ${c.due} below`)} onPress={() => router.push(`/trip/${number}/sign` as never)} testID="sign-open" />}
        </View>
      )}

      {!c.no_pay ? (<>
        <H2>{`2. Pay ${c.due}`}</H2>
        {!c.paying ? (
          <Section testID="sign-pay-pay-locked"><P>{c.card_off ? 'The e-Transfer details open' : 'Payment opens'} here as soon as {c.step === 'drivers' ? 'every driver has signed' : 'you sign'}. {c.deposit_line}</P></Section>
        ) : c.pushed_back ? (
          <Section title="Nothing to pay" testID="pay-pushed-back"><P>{c.pushed_back}</P></Section>
        ) : (<>
          {c.pay_choice ? (
            <Section title="How you pay" testID="pay-choice">
              {c.pay_choice.options.map((o) => (
                <Radio key={o.method} label={o.label} body={o.off ?? o.note} on={c.pay_choice?.state.choice === o.method} disabled={!!o.off || busy === 'choice'}
                  onPress={() => void choose(o.method)} testID={`pay-choice-${o.method}`} />))}
              {asking && ask ? (
                <View testID="pay-choice-plan" style={{ marginTop: space.sm }}>
                  <Notice tone="warn">{`${ask.title}. ${ask.body}`}</Notice>
                  <Button label={ask.yes} busy={busy === 'choice'} onPress={() => void choose(asking, true)} testID="pay-choice-plan-yes" />
                  <Button label="Keep my card coverage" variant="ghost" onPress={() => setAsking(null)} testID="pay-choice-plan-no" />
                </View>
              ) : null}
              {c.pay_choice.fee ? <Small testID="pay-choice-fee">{c.pay_choice.fee}</Small> : null}
            </Section>
          ) : null}
          {c.etransfer ? (
            <View testID="pay-card-off"><EtransferBox s={c.etransfer} onDone={again} /><Small>{c.deposit_line}</Small></View>
          ) : c.offline ? (
            <Section title="How you pay" testID="pay-offline"><P>{c.offline.text}</P><Small>{c.offline.deposit}</Small></Section>
          ) : (
            <Section title="Card" testID="pay-box">
              {c.account === 'email' ? <ReceiptEmail onDone={again} /> : c.account ? <Notice tone="bad">Confirm your account first: open the link we emailed you, or verify your phone number under Profile.</Notice> : null}
              {g ? <GiftBox number={number} state={g} depositCents={c.deposit_cents} onChange={setGift} onPaid={() => router.replace(`/trip/${number}?paid=1` as never)} /> : null}
              {c.card_closed ? <Notice tone="warn">Your coverage is on your credit card, and card payments are paused for a short while. Please try again later, or message us from your booking.</Notice> : null}
              {!covered && !c.card_closed ? (<>
                <Button label={`Pay ${g && g.applied_cents > 0 ? c$(g.card_due_cents) : c.due}`} busy={busy === 'card'} disabled={unconfirmed} onPress={() => void payByCard()} testID="pay-now" />
                {cardMsg ? <Notice tone="bad">{cardMsg}</Notice> : null}
                <Small>Card details go straight to our payment provider. CarmaCars never sees your full card number.</Small>
                <Small style={{ marginTop: space.sm }}>{c.deposit_line}</Small>
              </>) : null}
            </Section>
          )}
          <Section title="What you pay now" testID="pay-summary">
            <PriceLines p={{ ...c.price, deposit_cents: null }} />
            {g && g.applied_cents > 0 ? <View testID="sum-gift" style={{ marginTop: space.sm }}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={type.body}>Gift cards</Text><Text style={type.body}>−{c$(g.applied_cents)}</Text></Row>
              <Row style={{ justifyContent: 'space-between' }}><Text style={[type.body, { fontFamily: font.semi }]}>By card now</Text><Text style={[type.body, { fontFamily: font.semi }]}>{c$(g.card_due_cents)}</Text></Row>
            </View> : null}
          </Section>
        </>)}
      </>) : c.etransfer ? <View testID="sign-pay-deposit"><EtransferBox s={c.etransfer} title="Send the deposit by e-Transfer" onDone={again} /></View> : null}
      {c.tips ? <TipPicker number={number} options={c.tips} source="checkout" onDone={again} /> : null}
    </Screen>
  );
}

/** An account made by phone (web ReceiptEmail.tsx, 0091): an email for the receipts before the first payment. */
function ReceiptEmail({ onDone }: { onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [email, setEmail] = useState('');
  return (
    <View testID="receipt-email" style={{ marginBottom: space.md }}>
      <P>We send your receipt and the signed agreement by email. Add your email to pay.</P>
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" autoCorrect={false} error={a.error}
        help="We also email you a link to confirm it; you can then sign in with it too." testID="receipt-email-input" />
      <Button label={a.busy ? 'Saving' : 'Save and continue to payment'} busy={!!a.busy} onPress={() => void a.act('email', () => api.call('renter.receiptEmail', { body: { email } })).then((r) => { if (r.ok) onDone(); })} testID="receipt-email-save" />
    </View>
  );
}

const st = {
  left: { backgroundColor: color.field, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md },
  pill: { flex: 1, minHeight: 44, borderRadius: radius.pill, borderWidth: 1, borderColor: color.line, backgroundColor: color.white, paddingHorizontal: space.sm },
  dot: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: color.line, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: color.white }
};
