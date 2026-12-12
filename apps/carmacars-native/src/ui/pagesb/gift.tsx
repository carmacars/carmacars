import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import type { ResponseOf } from '@/shared';
import type { BGiftFacts } from '../../../../../web/src/features/mobile-api/routes-pages.ts';
import { money } from '@/logic/format';
import { openSite } from '@/native';
import { payByCard } from '@/ui/card-pay';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Chip, Field, Notice, Pair, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { useOpenLink } from '@/ui/pagesb/blocks';
import { amountProblem, emailOk, parseDollars, sendDateProblem } from '../../../../../web/src/features/gift-cards/model.ts';

// REQ-844 slice 1, pages B: the gift card form of /gift-cards (web/src/features/gift-cards/GiftBuy.tsx), with its words,
// checks and server actions (pagesb.gift*). The test card form is native. An Airwallex card goes into the provider's own
// sheet in the app (src/ui/card-pay.ts), as every card payment of the app does (app/trip/[number]/pay.tsx, REQ-741, REQ-844).
type Kind = 'purchased' | 'gifted_rental';
type Started = ResponseOf<'pagesb.giftStart'>;
const cents = (c: number) => { const m = money(c); return m.includes('.') ? m : `${m}.00`; };

export function GiftBuy({ facts, today }: { facts: BGiftFacts; today: string; signedIn: boolean }) {
  const { api, session, me, config } = useApp();
  const router = useRouter();
  const go = useOpenLink();
  const [kind, setKind] = useState<Kind>('purchased');
  const [choice, setChoice] = useState(String(facts.presets_cents[1] ?? facts.presets_cents[0] ?? 10000));
  const [typed, setTyped] = useState('');
  const [car, setCar] = useState(facts.cars[0]?.vehicle_id ?? '');
  const [days, setDays] = useState(3);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [sendOn, setSendOn] = useState('');
  const [from, setFrom] = useState(me?.roles.name ?? '');
  const [price, setPrice] = useState<{ key: string; cents: number | null }>({ key: '', cents: null });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ wait: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState<Started | null>(null);
  const [card, setCard] = useState({ name: '', number: '', exp: '', cvc: '' });
  const [done, setDone] = useState<{ token?: string } | null>(null);

  // the gifted rental's price, for the car and days chosen
  const priceKey = kind === 'gifted_rental' && car ? `${car}:${days}` : '';
  useEffect(() => {
    if (!priceKey) return;
    let live = true;
    void api.call('pagesb.giftPrice', { body: { vehicle: car, days } }).then((r) => { if (live) setPrice({ key: priceKey, cents: r.ok ? r.data?.amount_cents ?? null : null }); });
    return () => { live = false; };
  }, [api, car, days, priceKey]);
  const pricing = !!priceKey && price.key !== priceKey;
  const amount = kind === 'gifted_rental' ? (pricing ? null : price.cents) : choice === 'custom' ? parseDollars(typed) : Number(choice);
  const carName = facts.cars.find((c) => c.vehicle_id === car)?.name ?? '';
  const rentalText = kind === 'gifted_rental' && carName ? `${days} ${days === 1 ? 'day' : 'days'} in the ${carName}` : null;
  const later = !!sendOn && sendOn > today;

  const next = async () => {
    const fe: Record<string, string> = {};
    if (kind === 'purchased') { const a = amountProblem(amount ?? null, facts.min_cents, facts.max_cents); if (a) fe.amount = a; }
    else if (!amount) fe.vehicle = 'This car cannot be priced for those days. Pick another, or choose an amount.';
    else if (amount > facts.max_cents) fe.vehicle = `A gifted rental is ${money(facts.max_cents)} at most online. Choose fewer days.`;
    if (!name.trim()) fe.name = 'Enter the recipient\'s name.';
    if (!emailOk(email)) fe.email = 'Enter the recipient\'s email.';
    const w = sendDateProblem(sendOn, today); if (w) fe.sendOn = w;
    setErrors(fe);
    if (Object.keys(fe).length) return;
    if (!session) { router.push('/sign-in'); return; }
    setBusy(true); setMsg(null);
    const r = await api.call('pagesb.giftStart', { body: { kind, amount_cents: kind === 'purchased' ? amount ?? undefined : undefined, vehicle_id: kind === 'gifted_rental' ? car : undefined,
      days: kind === 'gifted_rental' ? days : undefined, recipient_name: name, recipient_email: email, message, send_on: sendOn, buyer_name: from } });
    setBusy(false);
    if (!r.ok) { const x = r.fieldErrors ?? {}; setErrors({ ...x, ...(x.recipient_name ? { name: x.recipient_name } : {}), ...(x.recipient_email ? { email: x.recipient_email } : {}) }); setMsg({ wait: false, text: r.message }); return; }
    setPay(r.data);
  };

  // Airwallex's own native card sheet (src/ui/card-pay.ts): the card never touches the app; the server reads the payment
  // from Airwallex before the gift is sent (pagesb.giftFinish, as on the site)
  const sheet = async () => {
    if (!pay) return;
    setMsg(null);
    const done = await payByCard(pay.clientSecret, pay.amountCents, config?.card_wallets);
    if (done.kind === 'cancelled') return;
    if (done.kind === 'site') { await openSite('/gift-cards#buy', config?.site_url); return; }
    if (done.kind === 'error') { setMsg({ wait: false, text: done.message }); return; }
    if (done.kind === 'processing') { setMsg({ wait: true, text: 'Your payment is processing. We will email you when it clears.' }); return; }
    setBusy(true); setMsg({ wait: true, text: 'Card approved. We are sending your gift card.' });
    const f = await api.call('pagesb.giftFinish', { params: { id: pay.id }, body: { intentId: done.intentId } });
    setBusy(false);
    if (f.ok && f.data.ok) { setDone({ token: f.data.view_token }); setMsg(null); return; }
    setMsg({ wait: false, text: f.ok ? f.data.message ?? 'Something went wrong. Please try again.' : f.message });
  };
  const charge = async () => {
    if (!pay) return;
    const fe: Record<string, string> = {};
    if (!card.name.trim()) fe.cardName = 'Enter the name on the card.';
    if (card.number.replace(/\D/g, '').length < 13) fe.number = 'Enter the card number.';
    if (!/^\d{2}\s*\/\s*\d{2}$/.test(card.exp)) fe.exp = 'Use MM / YY.';
    if (!/^\d{3,4}$/.test(card.cvc)) fe.cvc = 'Enter the 3 or 4 digits.';
    setErrors(fe);
    if (Object.keys(fe).length) return;
    setBusy(true); setMsg(null);
    const c = await api.call('pagesb.giftFake', { params: { id: pay.id }, body: { intentId: pay.intentId, number: card.number, name: card.name, exp: card.exp } });
    if (!c.ok || c.data.status !== 'succeeded') { setMsg({ wait: false, text: c.ok ? c.data.error ?? 'Your card was declined.' : c.message }); setBusy(false); return; }
    setMsg({ wait: true, text: 'Card approved. We are sending your gift card.' });
    const f = await api.call('pagesb.giftFinish', { params: { id: pay.id }, body: { intentId: pay.intentId } });
    setBusy(false);
    if (f.ok && f.data.ok) { setDone({ token: f.data.view_token }); setMsg(null); return; }
    setMsg({ wait: false, text: f.ok ? f.data.message ?? 'Something went wrong. Please try again.' : f.message });
  };

  const summary = (
    <Card style={{ marginTop: space.md }}>
      <Text style={type.small}>{kind === 'gifted_rental' ? 'Gifted rental' : 'Gift card'} for {name || 'Your recipient'}</Text>
      {rentalText ? <Pair k="Rental" v={rentalText} /> : null}
      <Pair k="Delivery" v={later ? new Date(`${sendOn}T12:00:00Z`).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : 'By email, when paid'} />
      <Pair k="Total" v={amount ? cents(amount) : kind === 'gifted_rental' && pricing ? 'Pricing' : '$0.00'} strong />
    </Card>
  );

  if (done) return (
    <Appear>
      <Card testID="gift-done">
        <Text accessibilityRole="header" style={type.h2}>Your gift is paid</Text>
        <Text style={[type.body, { marginTop: space.sm }]}>{later ? `We email it to ${name} on the day you chose.` : `We emailed it to ${name} just now.`} Your receipt is on its way to you.</Text>
        {done.token ? <Button label="Print the card" variant="outline" onPress={() => go(`/gift-cards/card/${done.token}`)} /> : null}
        <Button label="See my gift cards" onPress={() => go('/account/gift-cards')} />
      </Card>
    </Appear>
  );

  if (pay) return (
    <View testID="gift-pay-form">
      <Card>
        <Text accessibilityRole="header" style={type.h2}>Pay {cents(pay.amountCents)}</Text>
        {pay.provider === 'fake' ? <>
          <Field label="Name on the card" value={card.name} onChangeText={(x) => setCard({ ...card, name: x })} autoComplete="cc-name" error={errors.cardName} />
          <Small style={{ marginBottom: space.sm }}>Test mode: use a test card, for example 4242 4242 4242 4242.</Small>
          <Field label="Card number" value={card.number} onChangeText={(x) => setCard({ ...card, number: x })} keyboardType="number-pad" autoComplete="cc-number" placeholder="1234 1234 1234 1234" error={errors.number} />
          <Field label="Expiry (MM / YY)" value={card.exp} onChangeText={(x) => setCard({ ...card, exp: x })} keyboardType="number-pad" autoComplete="cc-exp" placeholder="MM / YY" error={errors.exp} />
          <Field label="Security code" value={card.cvc} onChangeText={(x) => setCard({ ...card, cvc: x })} keyboardType="number-pad" autoComplete="cc-csc" placeholder="123" error={errors.cvc} />
          {msg ? <Notice tone={msg.wait ? 'warn' : 'bad'}>{msg.text}</Notice> : null}
          <Button label={busy ? 'Paying' : `Pay ${cents(pay.amountCents)}`} onPress={() => void charge()} busy={busy} testID="gift-pay" />
        </> : <>
          <Text style={[type.body, { marginTop: space.sm }]}>Card details go straight to our payment provider. CarmaCars never sees your full card number.</Text>
          {msg ? <Notice tone={msg.wait ? 'warn' : 'bad'}>{msg.text}</Notice> : null}
          <Button label={busy ? 'Paying' : `Pay ${cents(pay.amountCents)}`} busy={busy} onPress={() => void sheet()} testID="gift-pay-card" />
        </>}
        <Button label="Change the gift" variant="outline" disabled={busy} onPress={() => { setPay(null); setMsg(null); }} />
        <Small>Charged now. No HST on a gift card: HST is in the rental it pays for.</Small>
      </Card>
      {summary}
    </View>
  );

  return (
    <View testID="gift-form">
      <Card>
        <Text style={[type.label, { marginBottom: space.xs }]}>What to give</Text>
        <Chip label="A gift card" on={kind === 'purchased'} onPress={() => setKind('purchased')} testID="gift-kind-card" />
        <Small style={{ marginBottom: space.sm }}>An amount for any rental. It never expires.</Small>
        {facts.cars.length ? <><Chip label="A gifted rental" on={kind === 'gifted_rental'} onPress={() => setKind('gifted_rental')} testID="gift-kind-rental" />
          <Small style={{ marginBottom: space.md }}>A car for a number of days, as a credit in their account.</Small></> : null}
        {kind === 'purchased' ? <View style={{ marginBottom: space.md }}>
          <Text style={[type.label, { marginBottom: space.xs }]}>Amount</Text>
          <Wrap>
            {facts.presets_cents.map((c) => <Chip key={c} label={money(c)} on={choice === String(c)} onPress={() => setChoice(String(c))} />)}
            <Chip label="Other" on={choice === 'custom'} onPress={() => setChoice('custom')} />
          </Wrap>
          {choice === 'custom' ? <View style={{ marginTop: space.sm }}><Field label="Your amount ($)" value={typed} onChangeText={setTyped} keyboardType="decimal-pad" placeholder={`${facts.min_cents / 100} to ${facts.max_cents / 100}`} /></View> : null}
          {errors.amount ? <Text style={[type.small, { color: color.red }]}>{errors.amount}</Text> : null}
        </View> : <View style={{ marginBottom: space.md }}>
          <Text style={[type.label, { marginBottom: space.xs }]}>Car</Text>
          <Wrap>{facts.cars.map((c) => <Chip key={c.vehicle_id} label={c.name} on={car === c.vehicle_id} onPress={() => setCar(c.vehicle_id)} />)}</Wrap>
          {errors.vehicle ? <Text style={[type.small, { color: color.red }]}>{errors.vehicle}</Text> : null}
          <Text style={[type.label, { marginTop: space.md, marginBottom: space.xs }]}>Days</Text>
          <Wrap>{Array.from({ length: facts.rental_max_days }, (_, i) => i + 1).map((n) => <Chip key={n} label={`${n} ${n === 1 ? 'day' : 'days'}`} on={days === n} onPress={() => setDays(n)} />)}</Wrap>
        </View>}
        <Field label="Their name" value={name} onChangeText={setName} maxLength={120} error={errors.name} />
        <Field label="Their email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" maxLength={200} error={errors.email}
          help={kind === 'gifted_rental' ? 'A gifted rental can be used only by the account with this email.' : 'We email the gift card here.'} />
        <Field label="Message (optional)" value={message} onChangeText={setMessage} multiline maxLength={500} help={`${message.length} / 500`} />
        <WhenField label="Send it on (optional)" mode="date" value={sendOn} min={today} onChange={setSendOn} error={errors.sendOn} />
        <Small style={{ marginBottom: space.md }}>{sendOn ? <Text style={{ color: color.red }} onPress={() => setSendOn('')}>Clear the date. </Text> : null}Empty: we email it as soon as it is paid.</Small>
        <Field label="From" value={from} onChangeText={setFrom} autoComplete="name" maxLength={120} help="The name they see on the gift." />
        {msg ? <Notice tone={msg.wait ? 'warn' : 'bad'}>{msg.text}</Notice> : null}
        <Button label={busy ? 'Getting the card form' : session ? `Continue to pay ${amount ? cents(amount) : ''}`.trim() : 'Sign in to continue'} onPress={() => void next()} busy={busy}
          disabled={kind === 'gifted_rental' && pricing} hint={kind === 'gifted_rental' && pricing ? 'Wait a moment: the price is loading.' : undefined} testID="gift-continue" />
        {!session ? <Small>You sign in or create your account first, then come back here: what you typed is kept.</Small> : null}
      </Card>
      {summary}
    </View>
  );
}
