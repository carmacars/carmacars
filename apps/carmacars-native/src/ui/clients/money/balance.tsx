import { useEffect, useState } from 'react';
import { Share, Text, View } from 'react-native';
import { color, font, radius, space, type } from '@/theme';
import { Notice } from '@/ui/kit';
import type { ClientCtx } from '../types';
import { CARD_PAUSED_TITLE, cardOn, cardPausedWhy, etransferMessage, fmt, money, type CardPayments } from './pure';
import { B, Btn, refusal, useMoneyAct, useRun } from './parts';

// REQ-842: web/src/features/money/CardPausedNote.tsx, BalanceActions.tsx and useCardPayments.ts, for the app.

/** Hotfix 3650: what staff see where a card tool was while card payments are paused. The phone has no clipboard module in
 *  this build: the button opens the share sheet, whose Copy puts the message on the clipboard; the message is selectable too. */
export function CardPausedNote({ card, bookingNumber, rentalCents = 0, depositCents = 0, firstName, compact = false }: {
  card: Pick<CardPayments, 'reason' | 'e_transfer_email'> | null | undefined; bookingNumber: string; rentalCents?: number; depositCents?: number; firstName?: string | null; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const text = etransferMessage({ firstName, bookingNumber, email: card?.e_transfer_email ?? null, rentalCents, depositCents, fmt });
  const copy = () => { void Share.share({ message: text }).then((r) => { if (r.action === Share.sharedAction) { setCopied(true); setTimeout(() => setCopied(false), 1800); } }).catch(() => undefined); };
  return (
    <Notice tone="warn" title={CARD_PAUSED_TITLE}>
      <Text style={[type.body, { color: color.warn }]}>{cardPausedWhy(card)} Collect a card, card links and deposit holds are off. Ask the renter to e-Transfer{compact ? '.' : ': copy the message below and send it by text, email or WhatsApp. When they upload the screenshot (or you report it), Finance confirms it in one tap.'}</Text>
      {!compact ? <Text selectable testID="card-paused-message" style={{ fontFamily: font.text, fontSize: 14, color: color.ink, backgroundColor: color.white, borderRadius: radius.sm, padding: space.md, marginVertical: space.sm }}>{text}</Text> : null}
      <Btn label={copied ? 'Copied' : 'Copy the e-Transfer message'} onPress={copy} testID="card-paused-copy" />
    </Notice>
  );
}

// the card state, asked once per app session and shared by every tool (web: once per page load)
let asked: Promise<CardPayments | null> | null = null;
export function useCardPayments(): CardPayments | null {
  const { fn } = useMoneyAct();
  const [s, setS] = useState<CardPayments | null>(null);
  useEffect(() => {
    let live = true;
    asked ??= fn<CardPayments | null>('money.cardState', {}).then((r) => (r.ok ? r.data : null)).catch(() => null);
    void asked.then((x) => { if (live) setS(x); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}

/** What is open after a change, and the ways to settle it: a pay link for exactly the balance, the saved card, or the Money tab. */
export function BalanceActions({ ctx, booking, open, rental, fees, card, reach, why }: { ctx: ClientCtx; booking: string; open: number; rental?: number; fees?: number;
  card?: { brand: string; last4: string } | null; reach?: { email: boolean; mobile: boolean } | null; why?: string }) {
  const { fn } = useMoneyAct();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useRun();
  const cardState = useCardPayments();
  if (open <= 0) return <Text style={[type.small, { marginBottom: space.sm }]} testID="bal-none">Nothing is open on this booking.</Text>;
  const reason = why ? `the new balance of your booking (${why})` : 'the balance of your booking';
  const send = (channel: 'email' | 'text') => run(async () => {
    const r = await fn<{ amount_cents: number; sent?: { ok: boolean; reason?: string } | null }>('money.startCardRequest', { booking, kind: 'charge', covers: 'balance', amount_cents: null, reason, channel });
    setMsg(r.ok ? { ok: !!r.data.sent?.ok || !r.data.sent, text: r.data.sent?.ok === false ? `Not sent: ${r.data.sent.reason}` : `The renter has a pay link for ${money(r.data.amount_cents, { cents: true })} by ${channel === 'email' ? 'email' : 'text'}.` } : { ok: false, text: refusal(r) });
    ctx.reload();
  });
  const charge = () => run(async () => {
    const r = await fn<{ ok: boolean; message?: string }>('money.chargeSavedCard', { booking, amount_cents: open, reason: why ?? 'The balance of the booking', covers: 'balance' });
    setMsg(r.ok ? { ok: r.data.ok, text: r.data.ok ? `${money(open, { cents: true })} charged to the saved card.` : `Not charged: ${r.data.message}` } : { ok: false, text: refusal(r) });
    ctx.reload();
  });
  const toMoney = () => ctx.open(`${ctx.path.split('?')[0]}?tab=money`);
  return (
    <View testID="bal-open">
      <Notice tone="warn">
        <Text style={[type.body, { color: color.warn, marginBottom: space.sm }]}><B>Open now: {money(open, { cents: true })}</B>{rental !== undefined && fees !== undefined ? ` (rental ${money(rental, { cents: true })}, fees ${money(fees, { cents: true })})` : ''}. Tell the renter and take the payment:</Text>
        {!cardOn(cardState) ? <>
          <CardPausedNote compact card={cardState} bookingNumber={booking} rentalCents={open} />
          <Btn kind="quiet" label="Record cash or e-Transfer" onPress={toMoney} />
        </> : <>
          {reach?.mobile ? <Btn label="Text a pay link" onPress={() => send('text')} disabled={pending} busy={pending} testID="bal-text" /> : null}
          {reach?.email !== false ? <Btn kind={reach?.mobile ? 'ghost' : 'primary'} label="Email a pay link" onPress={() => send('email')} disabled={pending} testID="bal-email" /> : null}
          {reach && !reach.mobile ? <Text style={[type.small, { marginBottom: space.sm }]} testID="bal-no-mobile">No mobile number on file: the link goes by email.</Text> : null}
          {card ? <Btn kind="ghost" label={`Charge ${card.brand} ${card.last4} (renter agreed)`} onPress={charge} disabled={pending} testID="bal-charge" /> : null}
          <Btn kind="quiet" label="Record cash or e-Transfer" onPress={toMoney} />
        </>}
        {msg ? <Text style={[type.small, { color: msg.ok ? color.body : color.red }]} testID="bal-msg">{msg.text}</Text> : null}
      </Notice>
    </View>
  );
}
