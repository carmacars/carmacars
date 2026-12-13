import { useState } from 'react';
import { Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { BLOCKED_TEXT, applicable, giftLine, type GiftState } from '@/logic/renter/shared';
import { money } from '@/logic/format';
import { color, font, radius, space, type } from '@/theme';
import { Button, Field, Row, Small } from '@/ui/kit';
import { Say } from '@/ui/account/parts';
import { forgetTrip } from './load';

/** The site's money(c, { cents: true }): always with the cents. */
const c$ = (c: number) => { const m = money(c); return !m || /\.\d\d$/.test(m) ? m : `${m}.00`; };

// Sign and pay with gift cards (the site's GiftPay, migration 3600): the balance is used before the card. Apply a card,
// remove it, or add a code first; the card then pays only what is left, and when the gift cards pay all of it the booking
// is confirmed with one button. The card itself stays on the site's pay page (REQ-741).
export function GiftBox({ number, state, depositCents, onChange, onPaid }: { number: string; state: GiftState; depositCents: number; onChange: (s: GiftState) => void; onPaid: () => void }) {
  const { api } = useApp();
  const s = state;
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [code, setCode] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, body: { op: 'apply' | 'remove' | 'claim'; id?: string; code?: string }, ok: string) => {
    setBusy(key); setMsg(null);
    const r = await api.call('renter.gift', { params: { number }, body: { op: body.op, id: body.id, code: body.code } });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    onChange(r.data as GiftState); setMsg({ ok: true, text: ok }); forgetTrip();
    if (body.op === 'claim') { setCode(''); setAdding(false); }
  };
  const payAll = async () => {
    setBusy('pay'); setMsg(null);
    const r = await api.call('renter.gift', { params: { number }, body: { op: 'pay', id: undefined, code: undefined } });
    const d = r.ok ? r.data as { ok: boolean; message?: string } : null;
    if (d?.ok) { forgetTrip(); onPaid(); return; }
    setBusy(null);
    setMsg({ ok: false, text: r.ok ? d?.message ?? 'Not confirmed. Please try again or call us.' : r.message });
  };
  const open = s.cards.filter((c) => !s.applications.some((a) => a.gift_card_id === c.id));
  const showBox = !s.blocked || s.applications.length > 0 || s.cards.length > 0;
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.sm, paddingVertical: space.xs, flexWrap: 'wrap' as const };
  return (
    <View>
      {showBox ? (
        <View testID="gift-pay-box" style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.md }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={type.h3}>Gift cards</Text>
            {s.applied_cents > 0 ? <Text testID="gift-applied" style={[type.body, { fontFamily: font.semi, color: color.ok }]}>−{c$(s.applied_cents)}</Text> : null}
          </Row>
          {s.blocked ? <View testID="gift-blocked"><Small style={{ color: color.muted }}>{BLOCKED_TEXT[s.blocked]}</Small></View> : (<>
            {s.applications.map((a) => (
              <View key={a.id} style={row}>
                <Text style={[type.body, { flex: 1 }]}>Card ending <Text style={{ fontFamily: font.semi }}>{a.code_last4}</Text></Text>
                <Text style={type.body}>−{c$(a.amount_cents)}</Text>
                <Button label={busy === a.id ? 'Removing' : 'Remove'} variant="outline" busy={busy === a.id} disabled={!!busy} style={{ minHeight: 40 }} testID="gift-remove"
                  onPress={() => void run(a.id, { op: 'remove', id: a.id }, 'Removed. The balance is back on your gift card.')} />
              </View>))}
            {open.map((c) => {
              const can = applicable(s, c.balance_cents);
              return (
                <View key={c.id} style={row}>
                  <View style={{ flex: 1 }}><Text style={type.body}>{c.kind_label} ending <Text style={{ fontFamily: font.semi }}>{c.code_last4}</Text></Text>
                    <Small>{c$(c.balance_cents)} balance{c.rental_text ? `, ${c.rental_text}` : ''}</Small></View>
                  <Button label={busy === c.id ? 'Applying' : can > 0 ? `Use ${c$(can)}` : 'Nothing left to pay'} variant="outline" busy={busy === c.id} disabled={!!busy || can <= 0} style={{ minHeight: 40 }} testID="gift-apply"
                    onPress={() => void run(c.id, { op: 'apply', id: c.id }, 'Applied. Your card pays only what is left.')} />
                </View>);
            })}
            {adding ? (<View>
              <Field label="Gift card code" value={code} onChangeText={setCode} placeholder="CCGC-XXXX-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" autoCorrect={false} testID="gift-code" />
              <Button label={busy === 'add' ? 'Adding' : 'Add and use'} busy={busy === 'add'} disabled={!code.trim() || !!busy} hint={!busy && !code.trim() ? 'Type your gift card code first.' : undefined} testID="gift-code-add"
                onPress={() => void run('add', { op: 'claim', code }, 'Added and applied.')} />
            </View>) : <Text accessibilityRole="button" onPress={() => setAdding(true)} testID="gift-code-open" style={[type.body, { color: color.red, textDecorationLine: 'underline', marginVertical: space.xs }]}>Have a gift card code?</Text>}
            <View testID="gift-line"><Small>{giftLine(s, c$) || 'The balance of a gift card is used before your card. It never pays the deposit.'}</Small></View>
            {!s.has_saved_card && s.min_card_cents > 0 && open.length + s.applications.length > 0 ? <Small style={{ color: color.muted }}>{`At least ${c$(s.min_card_cents)} is paid by card: that saves the card for the ${money(depositCents)} deposit held at pickup.`}</Small> : null}
          </>)}
          {msg ? <Say tone={msg.ok ? 'ok' : 'bad'} testID="gift-message">{msg.text}</Say> : null}
        </View>) : null}
      {s.applied_cents > 0 && s.card_due_cents <= 0 ? (
        <View testID="gift-covered">
          <Small>{`Your saved card is kept for the ${money(depositCents)} refundable deposit, held on the day of pickup.`}</Small>
          <Button label={busy === 'pay' ? 'Confirming' : `Confirm with gift cards, ${c$(s.applied_cents)}`} busy={busy === 'pay'} disabled={!!busy} onPress={() => void payAll()} testID="gift-pay-all" />
        </View>) : null}
    </View>
  );
}
