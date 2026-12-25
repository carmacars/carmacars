import { useEffect, useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { API_URL } from '@/native';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Card, Field, Notice, Small } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { toCents } from './model';
import { failed, Msg, useField } from './parts';
import { CarList } from '../common/car-filter';

// web/src/features/field-portal/RenterHelp.tsx: renter help on the spot. A payment or the deposit hold by a pay link (text or
// email), a QR the renter scans with their own phone, or the renter typing on this phone. Field staff never type a card
// number; refunds and voids stay with Finance and Admin. The database checks each request.
interface HelpBooking { id: string; number: string; status: string; job: string | null; vehicle: string;
  renter: { name: string; mobile: string | null; email: string | null } | null; open_cents: number; deposit_cents: number; deposit_offline_cents?: number; deposit: 'taken' | 'not_taken' | 'waived' | 'none';
  signed: boolean; identity: boolean; drivers: Array<{ name: string; role: string; verified: boolean }> }
interface Can { money: boolean; verifyInPerson: boolean; sign: boolean; paperSignatures: boolean }
interface CardState { on: boolean; reason: 'setting' | 'processor' | null; e_transfer_email: string | null }

/** money(c, { cents: true }) of the site: always with the cents. */
const dollars = (c: number) => { const v = Math.abs(Math.round(Number(c ?? 0))); return `${c < 0 ? '-' : ''}$${Math.floor(v / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${String(v % 100).padStart(2, '0')}`; };
const digits = (n: string) => n.replace(/[^\d+]/g, '');

// ---------------------------------------------------------------- card payments paused (features/money/card-pay.ts, CardPausedNote)
let asked: Promise<CardState | null> | null = null;
function useCardState(): CardState | null {
  const { fn } = useField();
  const [s, setS] = useState<CardState | null>(null);
  useEffect(() => {
    let live = true;
    asked ??= fn<CardState | null>('cardState').then((r) => (r.ok ? r.data : null)).catch(() => null);
    void asked.then((x) => { if (live) setS(x); if (!x) asked = null; });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}
function etransferMessage(x: { firstName?: string | null; bookingNumber: string; email: string | null; rentalCents: number; depositCents: number }): string {
  const lines = [`Hi${x.firstName ? ` ${x.firstName}` : ''}, card payments are paused for a short while, so please pay by Interac e-Transfer:`, `Send to: ${x.email ?? 'our e-Transfer email'}`, `Message: ${x.bookingNumber}`];
  if (x.rentalCents > 0) lines.push(`Rental: ${dollars(x.rentalCents)}`);
  if (x.depositCents > 0) lines.push(`Refundable deposit: ${dollars(x.depositCents)} (given back by e-Transfer after the trip)`);
  if (x.rentalCents > 0 && x.depositCents > 0) lines.push(`Total: ${dollars(x.rentalCents + x.depositCents)}`);
  lines.push('Then upload the e-Transfer screenshot on your booking (Sign and pay), or reply with it. Thank you!');
  return lines.join('\n');
}
function CardPausedNote({ card, bookingNumber, rentalCents, depositCents, firstName }: { card: CardState; bookingNumber: string; rentalCents: number; depositCents: number; firstName: string | null }) {
  const [copied, setCopied] = useState(false);
  const text = etransferMessage({ firstName, bookingNumber, email: card.e_transfer_email, rentalCents, depositCents });
  // the app has no clipboard module: the phone's share sheet holds Copy
  const copy = async () => { try { const r = await Share.share({ message: text }); if (r.action !== Share.dismissedAction) { setCopied(true); setTimeout(() => setCopied(false), 1800); } } catch { /* closed */ } };
  return (
    <View testID="card-paused-note">
      <Notice tone="warn" title="Card payments are paused">
        <Text style={[type.body, { color: color.warn }]}>{card.reason === 'setting' ? 'An Admin turned card payments off in Program settings.' : 'The card processor is not taking payments right now.'} Collect a card, card links and deposit holds are off. Ask the renter to e-Transfer.</Text>
      </Notice>
      <Button label={copied ? 'Copied' : 'Copy the e-Transfer message'} onPress={() => void copy()} testID="card-paused-copy" />
    </View>
  );
}

function Collect({ b, kind, ctx }: { b: HelpBooking; kind: 'charge' | 'hold'; ctx: ClientCtx }) {
  const { fn } = useField();
  const [amount, setAmount] = useState(((kind === 'hold' ? b.deposit_cents : b.open_cents) / 100).toFixed(2));
  const [qr, setQr] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const card = useCardState();
  const cents = kind === 'hold' ? b.deposit_cents : toCents(amount);
  const ask = async (how: 'text' | 'email' | 'device' | 'qr') => {
    setMsg(null); setQr(null);
    if (!cents) { setMsg({ ok: false, text: 'Enter the amount.' }); return; }
    setPending(true);
    const r = await fn<{ url: string; sent?: { ok: boolean; to?: string | null; reason?: string | null } | null }>('cardRequest', { booking: b.number, kind, covers: kind === 'hold' ? undefined : 'balance', amount_cents: kind === 'hold' ? null : cents,
      reason: kind === 'hold' ? 'Deposit' : 'Rental', channel: how === 'qr' ? 'device' : how, back: `/staff/field/help/${b.number}` });
    if (!r.ok) { setPending(false); setMsg({ ok: false, text: failed(r) }); return; }
    if (how === 'device') { setPending(false); ctx.open(r.data.url); return; }
    if (how === 'qr') {
      const q = await fn<{ svg: string }>('qr', { url: `${API_URL}${r.data.url.split('?')[0]}` });
      setPending(false);
      if (!q.ok) { setMsg({ ok: false, text: failed(q) }); return; }
      setQr(q.data.svg);
      setMsg({ ok: true, text: 'The renter scans this with their phone camera and pays on their own phone.' }); return;
    }
    setPending(false);
    const sent = r.data.sent;
    setMsg({ ok: !!sent?.ok, text: sent?.ok ? `Link sent${sent.to ? ` to ${sent.to}` : ''}. It works for 3 days.` : `Not sent: ${sent?.reason ?? 'no answer'}` });
  };
  if (card && card.on === false) return <CardPausedNote card={card} bookingNumber={b.number} rentalCents={kind === 'charge' ? b.open_cents : 0} depositCents={kind === 'hold' ? b.deposit_offline_cents ?? b.deposit_cents : 0} firstName={b.renter?.name.split(' ')[0] ?? null} />;
  return (
    <Appear style={{ marginTop: space.sm }}>
      {kind === 'charge' ? <Field label="Amount ($)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" /> : null}
      <Button label="Show a QR for their phone" busy={pending} onPress={() => void ask('qr')} testID={`${kind}-qr`} />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}><Button label="Text the link" variant="outline" disabled={pending || !b.renter?.mobile} onPress={() => void ask('text')} testID={`${kind}-text`} />
          {!b.renter?.mobile ? <Small>Add the renter{'\''}s mobile number first</Small> : null}</View>
        <View style={{ flex: 1 }}><Button label="Email the link" variant="outline" disabled={pending || !b.renter?.email} onPress={() => void ask('email')} testID={`${kind}-email`} />
          {!b.renter?.email ? <Small>Enter the email address first</Small> : null}</View>
      </View>
      <Button label="They type it on my phone" variant="outline" disabled={pending} onPress={() => void ask('device')} />
      {qr ? <View accessible accessibilityRole="image" accessibilityLabel="QR code of the pay link" style={s.qr}><SvgXml xml={qr} width="100%" height="100%" /></View> : null}
      <Msg m={msg} />
      <Small>Never type a card number. Refunds stay with Finance.</Small>
    </Appear>
  );
}

function Tile({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return <View style={[s.tile, { backgroundColor: ok ? color.okSoft : color.redSoft }]} accessible accessibilityLabel={`${label}: ${value}`}>
    <Small>{label}</Small><Text style={[s.tileV, { color: ok ? color.ok : color.red }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text></View>;
}

export const RenterHelp: ClientComp<{ b: HelpBooking; can: Can }> = ({ p: { b, can }, ctx }) => {
  const [open, setOpen] = useState<'' | 'pay' | 'hold'>('');
  const depositOpen = b.deposit === 'not_taken' && b.deposit_cents > 0;
  const signBody = `CarmaCars: please sign the rental agreement for booking ${b.number} on your booking page: ${API_URL}/account/bookings/${b.number}`;
  return (
    <View testID="renter-help">
      <View style={s.tiles}>
        <Tile label="To pay" value={b.open_cents > 0 ? dollars(b.open_cents) : 'Paid'} ok={!(b.open_cents > 0)} />
        <Tile label="Deposit" value={b.deposit === 'taken' ? 'Taken' : b.deposit === 'waived' ? 'Waived' : b.deposit === 'none' ? 'None' : dollars(b.deposit_cents)} ok={!depositOpen} />
        <Tile label="Licence" value={b.identity ? 'Checked' : 'To check'} ok={b.identity} />
        <Tile label="Agreement" value={b.signed ? 'Signed' : 'To sign'} ok={b.signed} />
      </View>
      {can.money && b.open_cents > 0 ? <Card><Button label="Take a payment" variant={open === 'pay' ? 'outline' : 'primary'} onPress={() => setOpen(open === 'pay' ? '' : 'pay')} testID="help-pay" />
        {open === 'pay' ? <Collect b={b} kind="charge" ctx={ctx} /> : null}</Card> : null}
      {can.money && depositOpen ? <Card><Button label="Take the deposit hold" variant={open === 'hold' ? 'outline' : 'primary'} onPress={() => setOpen(open === 'hold' ? '' : 'hold')} testID="help-hold" />
        {open === 'hold' ? <Collect b={b} kind="hold" ctx={ctx} /> : null}</Card> : null}
      {can.verifyInPerson && !b.identity ? <Card testID="help-id">
        <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.xs }]}>Check the licence in person</Text>
        {b.drivers.map((d) => <Text key={d.name} style={type.body}>{'•'} {d.name}: {d.verified ? 'checked' : 'to check'}</Text>)}
        <Small style={{ marginVertical: space.sm }}>Take the licence photos with the licence reader, match the name and date of birth, and the person to the photo.</Small>
        {b.job ? <Button label="Check it on the pickup" onPress={() => ctx.open(`/staff/field/jobs/${b.job}`)} />
          : <Small>This booking is not on your list: ask Fleet to give you its pickup, then check the licence there.</Small>}
      </Card> : null}
      {can.sign && !b.signed ? <Card testID="help-sign">
        <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Get the agreement signed</Text>
        <Button label="They sign on my phone" onPress={() => ctx.open(`/staff/field/help/${b.number}/sign`)} />
        {b.renter?.mobile ? <Button label="Text them the signing link" variant="outline" onPress={() => void Linking.openURL(`sms:${digits(b.renter!.mobile!)}?&body=${encodeURIComponent(signBody)}`)} /> : null}
        {can.paperSignatures ? <Small>Paper only as the last resort, as the rules say: the office records it.</Small> : null}
      </Card> : null}
    </View>
  );
};

type Found = Array<{ id: string; number: string; status: string; renter: string | null; vehicle: string; mine: boolean }>;
export const HelpSearch: ClientComp<Record<string, never>> = ({ ctx }) => {
  const { fn } = useField();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<{ ok: true; data: Found } | { ok: false; message: string } | null>(null);
  const [pending, setPending] = useState(false);
  const find = async () => {
    if (q.trim().length < 3) return;
    setPending(true);
    const r = await fn<Found>('helpFind', { q });
    setPending(false);
    setRows(r.ok ? { ok: true, data: r.data } : { ok: false, message: failed(r) });
  };
  return (
    <View accessibilityRole="search">
      <Field label="Booking number, renter's name or phone" value={q} onChangeText={setQ} autoComplete="off" autoCorrect={false} returnKeyType="search" onSubmitEditing={() => void find()} testID="help-q" />
      <Button label={pending ? 'Looking' : 'Find the booking'} busy={pending} disabled={q.trim().length < 3} onPress={() => void find()} />
      {q.trim().length < 3 ? <Small>Type what to look for first (3 characters or more)</Small> : null}
      {rows && !rows.ok ? <Notice tone="bad">{rows.message}</Notice> : null}
      {rows?.ok ? (rows.data.length ? (
        <View testID="help-results" style={{ marginTop: space.sm }}>
          {<CarList rows={rows.data}>{(r) => (
            <Pressable key={r.id} accessibilityRole="link" onPress={() => ctx.open(`/staff/field/help/${r.number}`)} style={({ pressed }) => [s.result, pressed && { backgroundColor: color.field }]}>
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{r.number}: {r.renter ?? 'Renter'}</Text>
                <Small>{r.vehicle}, {r.status.replace(/_/g, ' ')}{r.mine ? ', on your list' : ''}</Small>
              </View>
            </Pressable>)}</CarList>}
        </View>) : <Small>No booking found. Try the booking number.</Small>) : null}
    </View>
  );
};

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  tile: { flexBasis: '47%', flexGrow: 1, borderRadius: radius.md, padding: space.md },
  tileV: { fontFamily: font.displayHeavy, fontSize: 20 },
  qr: { width: 240, height: 240, alignSelf: 'center', marginVertical: space.md, backgroundColor: color.white },
  result: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TOUCH + 8, paddingVertical: space.sm, paddingHorizontal: space.md, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, marginBottom: space.sm }
});
