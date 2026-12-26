import { sentence } from '@/logic/words';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useApp } from '@/app-state';
import { money, when } from '@/logic/format';
import { amountFor, coversFor, coversWords, etransferParts, pctLabel, tipButtonLabel, tipChoiceCents, tipPledgeWords, withTip, type DirectDeposit, type Etransfer, type TipOptionsView } from '@/logic/renter/shared';
import { photoProblem, takePhoto, type Shot } from '@/native';
import { color, font, radius, space, type } from '@/theme';
import { Badge, Button, Chip, Field, Notice, Pair, Row, Small, Wrap } from '@/ui/kit';
import { Section } from './parts';

// Paying the renter's way (REQ-844, the site's EtransferPay and TipPicker): the e-Transfer box (where to send it, the
// message, the exact amounts, then the screenshot to Finance) and the tip chooser. Every amount and rule is the site's
// (src/features/money); the screenshot goes through the site's own action.
const fmt = (c: number) => money(Number(c ?? 0));

/** A value the renter copies into their bank's app: long-press selects it. */
const Val = ({ v, testID }: { v: string; testID?: string }) => <Text selectable testID={testID} style={[type.body, { color: color.ink, fontFamily: font.semi, fontVariant: ['tabular-nums'], textAlign: 'right', flexShrink: 1 }]}>{v}</Text>;
const KV = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <Row style={{ justifyContent: 'space-between', paddingVertical: 5, alignItems: 'flex-start' }}><Text style={[type.body, { color: color.muted }]}>{k}</Text>{children}</Row>
);

export function EtransferBox({ s, title = 'Pay by e-Transfer', onDone }: { s: Etransfer; title?: string; onDone: () => void }) {
  const { api } = useApp();
  const parts = etransferParts(s);
  const both = parts.rental > 0 && parts.deposit > 0;
  const tip = parts.total > 0 ? Math.max(0, s.tip_cents ?? 0) : 0;
  const [choice, setChoice] = useState<'all' | 'rental' | 'deposit'>('all');
  const [amount, setAmount] = useState(() => (withTip(amountFor(parts, 'all'), 'all', tip) / 100).toFixed(2));
  const [sender, setSender] = useState('');
  const [file, setFile] = useState<Shot | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dd, setDd] = useState(false);
  const email = s.e_transfer_email ?? '';
  const pick = (c: 'all' | 'rental' | 'deposit') => { setChoice(c); setAmount((withTip(amountFor(parts, c), c, tip) / 100).toFixed(2)); };
  const why = !file ? 'Add the screenshot of your e-Transfer' : !(Number(amount) > 0) ? 'Enter the amount you sent' : null;
  const choose = async () => { const r = await takePhoto({ library: true }); if (r.ok) setFile(r.shot); else { const p = photoProblem(r); if (p) setMsg({ ok: false, text: p }); } };
  const send = async () => {
    if (why || !file) return;
    setBusy(true); setMsg(null);
    const r = await api.upload('renter.etransfer', { number: s.booking_number }, file, { amount, covers: coversFor(parts, choice), sender_name: sender });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.fieldErrors ? Object.values(r.fieldErrors).join(' ') : r.message }); return; }
    setMsg({ ok: true, text: `Thank you. We have your screenshot (${r.data.report_number}) and confirm it as soon as it is in the bank. You will get an email.` });
    setFile(null); onDone();
  };
  if (parts.total <= 0 && parts.cashRental <= 0 && parts.cashDeposit <= 0 && !s.open) return null;
  const d = s.card?.direct_deposit;
  return (
    <Section title={title} aside={<Badge label="Interac e-Transfer" tone="muted" />} testID="etransfer-pay">
      {s.card && !s.card.on ? <Small style={{ marginBottom: space.sm }}>Card payments are paused for a short while. Paying by e-Transfer confirms your booking the same way.</Small> : null}
      {s.open ? <Notice tone="ok"><Text style={[type.body, { color: color.ok }]}><Text style={{ fontFamily: font.semi }}>We have your screenshot ({s.open.report_number}).</Text> {fmt(s.open.amount_cents)} for {coversWords(s.open.covers)}, sent {sentence(when(s.open.reported_at))} We confirm it as soon as it is in the bank and email you.</Text></Notice> : (<>
        {s.declined ? <Notice tone="warn"><Text style={[type.body, { color: color.warn }]}><Text style={{ fontFamily: font.semi }}>We could not find your e-Transfer of {fmt(s.declined.amount_cents)} yet.</Text> {s.declined.reason}. Send it again, or upload a clearer screenshot below.</Text></Notice> : null}
        {parts.total > 0 ? <>
          {s.request ? <Small style={{ marginBottom: space.sm }}>We emailed you these details {sentence(when(s.request.sent_at))} Your booking is held while the e-Transfer arrives.</Small> : null}
          <Text style={type.body}>1. <Text style={{ fontFamily: font.semi }}>Send an Interac e-Transfer</Text> from your bank's app.</Text>
          <Text style={[type.body, { marginBottom: space.sm }]}>2. <Text style={{ fontFamily: font.semi }}>Upload the screenshot</Text> of the confirmation below.</Text>
          <View testID="etp-facts">
            <KV k="Send to"><Val v={email || 'Call us for the e-Transfer email'} testID="etp-email" /></KV>
            <KV k="Message"><Val v={s.booking_number} testID="etp-message" /></KV>
            {parts.rental > 0 ? <KV k="Rental"><Val v={fmt(parts.rental)} testID="etp-rental" /></KV> : null}
            {parts.deposit > 0 ? <KV k="Deposit"><Val v={fmt(parts.deposit)} testID="etp-deposit" /></KV> : null}
            {tip > 0 ? <KV k="Your tip"><Val v={fmt(tip)} /></KV> : null}
            {both || tip > 0 ? <KV k="Total"><Val v={fmt(parts.total + tip)} testID="etp-total" /></KV> : null}
          </View>
          <Small>Press and hold a value to copy it.</Small>
          {d ? <>
            <Button label="Or pay by direct deposit (bank transfer)" variant="outline" onPress={() => setDd(!dd)} />
            {dd ? <View testID="etp-direct-deposit">
              {d.account_name ? <Pair k="Account name" v={d.account_name} /> : null}
              {d.bank ? <Pair k="Bank" v={d.bank} /> : null}
              <KV k="Institution"><Val v={d.institution ?? ''} /></KV><KV k="Transit"><Val v={d.transit ?? ''} /></KV><KV k="Account"><Val v={d.account} /></KV>
              <Pair k="Reference" v={s.booking_number} />
            </View> : null}
          </> : null}
          {parts.deposit > 0 ? <Small style={{ marginTop: space.sm }}>The deposit is refundable: we send it back to you by e-Transfer after the trip, less anything owed.{s.deposit_card_cents > 0 && parts.deposit !== s.deposit_card_cents ? ` By e-Transfer it is ${fmt(parts.deposit)} (the card hold would be ${fmt(s.deposit_card_cents)}).` : ''} You can also pay it in cash at pickup instead.</Small> : null}
        </> : null}
        {parts.cashRental > 0 ? <Small>The rental of {fmt(parts.cashRental)} is paid in cash, as agreed with our team.</Small> : null}
        {parts.cashDeposit > 0 ? <Small>The refundable deposit of {fmt(parts.cashDeposit)} is paid in cash at pickup and given back in cash.</Small> : null}
        {parts.total > 0 && s.may_report ? <View style={{ marginTop: space.lg }} testID="etp-form">
          <Text style={[type.h3, { marginBottom: space.sm }]}>Sent it? Upload the screenshot</Text>
          {both ? <><Text style={[type.label, { marginBottom: space.xs }]}>What you sent</Text><Wrap style={{ marginBottom: space.md }}>
            {([['all', `Both, ${fmt(parts.total + tip)}`], ['rental', `The rental${tip > 0 ? ' and the tip' : ''}, ${fmt(parts.rental + tip)}`], ['deposit', `The deposit, ${fmt(parts.deposit)}`]] as const).map(([v, l]) => <Chip key={v} label={l} on={choice === v} onPress={() => pick(v)} testID={`etp-choice-${v}`} />)}
          </Wrap></> : null}
          <Field label="Amount sent ($)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" testID="etp-amount" />
          <Field label="Sent from (optional)" value={sender} onChangeText={setSender} autoComplete="name" placeholder="The name on your bank account" testID="etp-sender" />
          <Text style={[type.label, { marginBottom: space.xs }]}>Screenshot of the e-Transfer</Text>
          {file ? <Image source={{ uri: file.uri }} style={{ width: 120, height: 160, borderRadius: radius.md, marginBottom: space.sm }} contentFit="cover" accessibilityLabel="Your screenshot" /> : null}
          <Button label={file ? 'Choose another screenshot' : 'Choose the screenshot'} variant="outline" onPress={() => void choose()} testID="etp-file" />
          <Small style={{ marginBottom: space.md }}>A photo or screenshot of the confirmation (JPG, PNG or PDF, up to 10 MB).</Small>
          <Button label={busy ? 'Sending' : 'Send the screenshot'} onPress={() => void send()} busy={busy} disabled={!!why} testID="etp-send" />
          {why && !busy ? <Small style={{ textAlign: 'center' }}>{why}.</Small> : null}
        </View> : null}
      </>)}
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
    </Section>
  );
}

/** "Add a tip for the team": 10, 15 or 20% or an amount; by card on the payment link, or pledged while cards are off. */
export function TipPicker({ number, options, source, onDone }: { number: string; options: TipOptionsView; source: 'checkout' | 'receipt' | 'link'; onDone: () => void }) {
  const { api, config } = useApp();
  const [choice, setChoice] = useState(options.options[1] ? String(options.options[1].percent_bps) : 'custom');
  const [typed, setTyped] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!options.on) return null;
  const cents = tipChoiceCents(options, choice, typed);
  const why = cents === null ? (choice === 'custom' ? 'Type an amount of $1 or more first.' : 'Choose an amount first.') : '';
  const offline = options.card === false;
  const method = offline ? (options.method === 'cash' ? 'cash' : 'e_transfer') : 'card';
  const go = async () => {
    if (cents === null) return;
    setBusy(true); setMsg(null);
    const r = await api.call('renter.tipAdd', { params: { number }, body: { cents, percent: choice === 'custom' ? undefined : Number(choice), source } });
    setBusy(false);
    if (!r.ok) { setMsg(r.message); return; }
    // by card the site opens the payment link; the app opens it the same way as the pay screen (the card never touches the app)
    if (r.data.url) { const u = r.data.url.startsWith('/') ? `${config?.site_url ?? 'https://carmacars.ca'}${r.data.url}` : r.data.url; void Linking.openURL(u); }
    onDone();
  };
  return (
    <Section title="Add a tip for the team" testID="tip-picker">
      <Small style={{ marginBottom: space.sm }}>Optional. It goes to the people who looked after your rental: the person who booked it with you and the one who handed you the car.{options.paid_cents > 0 ? ` You have tipped ${fmt(options.paid_cents)}: thank you!` : ''}</Small>
      {offline && options.pledged ? <Notice tone="ok">{tipPledgeWords(options.pledged, { bookingNumber: number, email: options.e_transfer_email, fmt })}</Notice> : null}
      <Wrap style={{ marginBottom: space.md }}>
        {/* list: tip amount buttons, not a drop-down */}
        {options.options.map((o) => <Chip key={o.percent_bps} label={`${pctLabel(o.percent_bps)} (${fmt(o.cents)})`} on={choice === String(o.percent_bps)} onPress={() => setChoice(String(o.percent_bps))} testID={`tip-${o.percent_bps}`} />)}
        <Chip label="Another amount" on={choice === 'custom'} onPress={() => setChoice('custom')} testID="tip-custom" />
      </Wrap>
      {choice === 'custom' ? <Field label="Amount ($)" value={typed} onChangeText={setTyped} keyboardType="decimal-pad" testID="tip-amount" /> : null}
      <Button label={busy ? (offline ? 'Saving' : 'Opening the card form') : offline && options.pledged ? `Change my tip to ${cents !== null ? fmt(cents) : 'this amount'}` : tipButtonLabel(method, cents, fmt)}
        onPress={() => void go()} busy={busy} disabled={cents === null} testID="tip-go" />
      {why ? <Small style={{ textAlign: "center" }}>{why}</Small> : null}
      {msg ? <Notice tone="bad">{msg}</Notice> : null}
    </Section>
  );
}

/** Paying by e-Transfer or direct deposit when cards are off (the site's PayOffline). */
export function PayOffline({ email, directDeposit, reference, amount, title = 'Pay by e-Transfer or direct deposit', testID = 'pay-offline' }: {
  email: string | null; directDeposit: DirectDeposit | null | undefined; reference: string; amount?: string | null; title?: string; testID?: string }) {
  const d = directDeposit ?? null;
  return (
    <Section title={title} testID={testID}>
      <KV k="Interac e-Transfer to"><Val v={email ?? 'the email on your invoice'} testID={`${testID}-email`} /></KV>
      <KV k="Message"><Val v={reference} /></KV>
      {amount ? <KV k="Amount"><Val v={amount} /></KV> : null}
      {d ? <>
        <Small style={{ marginTop: space.sm }}>Or by direct deposit (bank transfer), with {reference} as the reference:</Small>
        {d.account_name ? <Pair k="Account name" v={d.account_name} /> : null}
        {d.bank ? <Pair k="Bank" v={d.bank} /> : null}
        <KV k="Institution"><Val v={d.institution ?? ''} /></KV><KV k="Transit"><Val v={d.transit ?? ''} /></KV><KV k="Account"><Val v={d.account} /></KV>
      </> : null}
      <Small style={{ marginTop: space.sm }}>We mark it paid when it arrives, usually the same business day. Cash is welcome at pickup.</Small>
    </Section>
  );
}
