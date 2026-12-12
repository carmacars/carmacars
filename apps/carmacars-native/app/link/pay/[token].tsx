import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { AccountResponses } from '@/logic/account/shared';
import { when } from '@/logic/format';
import { cents } from '@/logic/account/words';
import { openSite } from '@/native';
import { color, font, space, type } from '@/theme';
import { Busy, Button, Failed, Screen, Small } from '@/ui/kit';
import { CopyButton, Dl, Moment, Section } from '@/ui/account/parts';

// A pay link (/pay/[token], web app/pay/[token]/page.tsx): what the payment is, then the card goes into the payment
// processor's own form on the site, in the browser inside the app (REQ-689: the card never touches the app). With card
// payments paused, the e-Transfer to send, each value copied with one tap. The link is the key: no sign-in.
type Pay = AccountResponses['link.pay'];

export default function PayLink() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api, config } = useApp();
  const r = useLoad<Pay>(`link:pay:${token}`, () => api.call('link.pay', { params: { token } }));
  if (r.loading) return <Screen><Busy label="Opening your pay link" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const f = r.data;
  const sub = f.vehicle_name ? `${f.vehicle_name}, ${when(f.pickup_at)} to ${when(f.return_at)}` : '';
  if (f.state === 'closed' || f.state === 'paid') return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="paylink-closed">
      <Stack.Screen options={{ title: 'Pay securely' }} />
      <Moment kind="receipt" play={f.state === 'paid'} />
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>{f.state === 'paid' ? 'Paid, thank you' : 'This link is no longer open'}</Text>
      <Text style={type.body}>{f.state === 'paid' ? 'We have it. Your receipt is in your email.' : 'Pay links work for a few days and only once. Ask us for a new one, or call us.'}</Text>
    </Screen>
  );
  const head = (title: string) => (<>
    <Text style={[type.eyebrow, { color: color.red }]}>Booking {f.booking_number}</Text>
    <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.xs }]}>{title}</Text>
    {sub ? <Small style={{ marginBottom: space.md }}>{sub}</Small> : null}
  </>);

  if (f.state === 'card_off') {
    const e = f.e_transfer;
    return (
      <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="paylink-card-off">
        <Stack.Screen options={{ title: 'Pay securely' }} />
        {head(f.kind === 'setup' ? 'No card needed now' : 'Pay by e-Transfer')}
        {f.kind === 'setup' || !e ? (
          <Section testID="paylink-setup-off"><Text style={type.body}>Card payments are paused for a short while, so there is no card to save. Anything owed is paid by Interac e-Transfer: we send you the details.</Text></Section>
        ) : (
          <Section title={f.kind === 'hold' ? 'The refundable deposit' : `Pay ${cents(f.amount_cents)}`} testID="etransfer-pay">
            {e.paused ? <View testID="etp-paused"><Small style={{ marginBottom: space.sm }}>Card payments are paused for a short while. Paying by e-Transfer confirms your booking the same way.</Small></View> : null}
            {e.total > 0 ? (<>
              <Text style={[type.body, { marginBottom: space.xs }]}>1. <Text style={{ fontFamily: font.semi, color: color.ink }}>Send an Interac e-Transfer</Text> from your bank&apos;s app.</Text>
              <Text style={[type.body, { marginBottom: space.md }]}>2. <Text style={{ fontFamily: font.semi, color: color.ink }}>Upload the screenshot</Text> of the confirmation.</Text>
              <Row k="Send to" v={e.email || 'Call us for the e-Transfer email'} copy={e.email ? e.email : null} label="email" />
              <Row k="Message" v={e.booking_number} copy={e.booking_number} label="booking number" />
              {e.rental > 0 ? <Row k="Rental" v={cents(e.rental)} copy={(e.rental / 100).toFixed(2)} label="rental amount" /> : null}
              {e.deposit > 0 ? <Row k="Deposit" v={cents(e.deposit)} copy={(e.deposit / 100).toFixed(2)} label="deposit amount" /> : null}
              {e.rental > 0 && e.deposit > 0 ? <Row k="Total" v={cents(e.total)} copy={(e.total / 100).toFixed(2)} label="total" strong /> : null}
              {e.direct_deposit ? (<View testID="etp-direct-deposit" style={{ marginTop: space.sm }}>
                <Text style={[type.label, { marginBottom: space.xs }]}>Or pay by direct deposit (bank transfer)</Text>
                <Dl rows={[
                  ...(e.direct_deposit.account_name ? [['Account name', e.direct_deposit.account_name] as [string, string]] : []),
                  ...(e.direct_deposit.bank ? [['Bank', e.direct_deposit.bank] as [string, string]] : []),
                  ['Institution', e.direct_deposit.institution ?? ''], ['Transit', e.direct_deposit.transit ?? ''], ['Reference', e.booking_number]]} />
                <Row k="Account" v={e.direct_deposit.account} copy={e.direct_deposit.account} label="account number" />
              </View>) : null}
              {e.deposit > 0 ? <View testID="etp-deposit-note"><Small style={{ marginTop: space.sm }}>The deposit is refundable: we send it back to you by e-Transfer after the trip, less anything owed.{e.deposit_card_cents > 0 && e.deposit !== e.deposit_card_cents ? ` By e-Transfer it is ${cents(e.deposit)} (the card hold would be ${cents(e.deposit_card_cents)}).` : ''} You can also pay it in cash at pickup instead.</Small></View> : null}
              <View testID="etp-upload-elsewhere" style={{ marginTop: space.md }}>
                <Small>Sent it? Upload the screenshot on your booking, or reply to our message with it.</Small>
                <Button variant="outline" label="Upload the screenshot on your booking" onPress={() => void openSite(`/account/bookings/${encodeURIComponent(e.booking_number)}/checkout`, config?.site_url)} />
              </View>
            </>) : null}
          </Section>)}
      </Screen>
    );
  }

  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="paylink">
      <Stack.Screen options={{ title: 'Pay securely' }} />
      {head(f.kind === 'hold' ? 'Deposit hold' : f.kind === 'setup' ? 'Save your card' : `Pay ${cents(f.amount_cents)}`)}
      <Section title="What this is">
        <Text style={[type.body, { marginBottom: space.md }]} testID="paylink-what">{f.what}</Text>
        <Button label={f.kind === 'hold' ? 'Place the hold' : f.kind === 'setup' ? 'Save my card' : `Pay ${cents(f.amount_cents)}`} testID="paylink-open"
          onPress={() => void openSite(`/pay/${encodeURIComponent(token)}`, config?.site_url).then(r.reload)} />
      </Section>
      <Small>The card is entered in our payment processor&apos;s secure form (card, Apple Pay or Google Pay). CarmaCars never sees or keeps the card number.</Small>
    </Screen>
  );
}

function Row({ k, v, copy, label, strong }: { k: string; v: string; copy: string | null; label: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, marginBottom: space.sm }}>
      <View style={{ flex: 1 }}><Small>{k}</Small><Text selectable style={[type.body, { color: color.ink, fontFamily: strong ? font.semi : font.text }]}>{v}</Text></View>
      {copy ? <View accessibilityLabel={`Copy ${label}`}><CopyButton text={copy} /></View> : null}
    </View>
  );
}
