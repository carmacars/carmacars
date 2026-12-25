import { useState } from 'react';
import { LayoutAnimation, Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { forgetLoaded, useAct, useApp, useLoad } from '@/app-state';
import { cardState, ledgerText, type AccGiftCard } from '@/logic/account/shared';
import { cents, day } from '@/logic/account/words';
import { color, font, radius, space, type } from '@/theme';
import { Busy, Button, Failed, Field, Screen, Small } from '@/ui/kit';
import { Head, Say, Section } from '@/ui/account/parts';
import { SortedList } from '@/ui/sorted-list';
import { newestFirst } from '../../../../web/src/lib/sort.ts';

// Gift cards (/account/gift-cards, migration 3600): the balance, the box to add a code (the email's link fills it), every
// card that is the renter's with its history, and the gifts they sent. The database checks every code.
type Data = { cards: AccGiftCard[]; sent: AccGiftCard[]; balance_cents: number };

export default function GiftCards() {
  const { code: initial } = useLocalSearchParams<{ code?: string }>();
  const { api, open } = useApp();
  const r = useLoad<Data>('account:gift-cards', () => api.call('account.giftCards'));
  const [code, setCode] = useState(initial ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { busy, act } = useAct();
  const claim = async () => {
    setMsg(null);
    const x = await act('claim', () => api.call('account.giftClaim', { body: { code } }));
    if (!x.ok) { setMsg({ ok: false, text: x.message }); return; }
    setMsg({ ok: true, text: x.data.already ? 'This gift card is already in your account.' : `Added: ${cents(x.data.card.balance_cents)} on the card ending ${x.data.card.code_last4}.` });
    setCode(''); forgetLoaded('account:gift-cards'); r.reload();
  };
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="account-gift-cards">
      <Stack.Screen options={{ title: 'Gift cards' }} />
      <Head title="Gift cards" purpose="Your balance is used before your card when you sign and pay. It never pays the deposit."
        action={<Button label="Give a gift card" variant="outline" onPress={() => open('/gift-cards')} style={{ minHeight: 40 }} />} />
      {r.loading ? <Busy label="Loading your gift cards" /> : !r.data ? <Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /> : (<>
        <Section testID="gift-balance">
          <Text style={[type.eyebrow, { color: color.red }]}>Balance</Text>
          <Text style={[type.d1, { fontVariant: ['tabular-nums'], marginBottom: space.md }]}>{cents(r.data.balance_cents)}</Text>
          <Field label="Add a gift card code" value={code} onChangeText={(v) => { setCode(v); setMsg(null); }} placeholder="CCGC-XXXX-XXXX-XXXX" autoCapitalize="characters" autoCorrect={false}
            autoComplete="off" returnKeyType="done" onSubmitEditing={() => { if (code.trim()) void claim(); }} testID="gift-claim-code" />
          <Button label={busy === 'claim' ? 'Adding' : 'Add'} onPress={() => void claim()} busy={busy === 'claim'} disabled={!code.trim()} hint={!code.trim() ? 'Type the code from your gift card email first.' : undefined} testID="gift-claim" />
          {!busy && !code.trim() ? <Small>Type the code from your gift card email first.</Small> : null}
          {msg ? <View style={{ marginTop: space.sm }}><Say tone={msg.ok ? 'ok' : 'bad'} testID="gift-claim-message">{msg.text}</Say></View> : null}
        </Section>
        <Section title="Your cards" delay={60}>
          {r.data.cards.length === 0 ? <View testID="gift-empty"><Small>No gift cards yet. Add a code above, or ask for one as a gift.</Small></View>
            : <SortedList list="renter-gift-cards" rows={r.data.cards}>{(c) => <Mine key={c.id} c={c} />}</SortedList>}
        </Section>
        <Section title="Gifts you sent" delay={120}>
          {r.data.sent.length === 0 ? (
            <Text style={type.small}>None yet. <Text style={{ color: color.red, textDecorationLine: 'underline' }} onPress={() => open('/gift-cards')} accessibilityRole="link">Give one</Text>.</Text>
          ) : <SortedList list="renter-gifts-sent" rows={r.data.sent}>{(c) => (
            <View key={c.id} style={[box, { backgroundColor: color.white }]}>
              <Top name={c.recipient_name} amount={cents(c.initial_cents)} />
              <Small>{c.kind_label}{c.rental_text ? `, ${c.rental_text}` : ''}. {c.sent_at ? `Emailed ${day(c.sent_at)}` : c.send_on ? `Emailed on ${day(`${c.send_on}T12:00:00Z`)}` : 'Waiting'}. {cardState(c)}.</Small>
            </View>
          )}</SortedList>}
        </Section>
      </>)}
    </Screen>
  );
}

const box = { padding: space.lg, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, marginBottom: space.sm, gap: space.xs } as const;
const Top = ({ name, amount }: { name: string; amount: string }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: space.sm }}>
    <Text style={[type.body, { color: color.ink, fontFamily: font.semi, flexShrink: 1 }]}>{name}</Text>
    <Text style={[type.h3, { fontVariant: ['tabular-nums'] }]}>{amount}</Text>
  </View>
);

function Mine({ c }: { c: AccGiftCard }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={[box, { backgroundColor: c.usable ? color.white : color.field }]}>
      <Top name={`${c.kind_label} ending ${c.code_last4}`} amount={cents(c.balance_cents)} />
      <Small>{cardState(c)}. From {c.buyer_name ?? 'CarmaCars'}, {cents(c.initial_cents)}{c.rental_text ? `, ${c.rental_text}` : ''}. {c.expires_at ? `Ends ${day(c.expires_at)}.` : 'Never expires.'}</Small>
      {c.message ? <Text style={type.small}>{`“${c.message}”`}</Text> : null}
      {c.history && c.history.length > 0 ? (<>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setOpen(!open); }} hitSlop={8}>
          <Text style={[type.small, { color: color.ink }]}>{open ? '▾' : '▸'} Balance history</Text>
        </Pressable>
        {open ? newestFirst(c.history, 'at').map((l, i) => { const t = ledgerText(l, cents); return (
          <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: space.xs, borderTopWidth: 1, borderTopColor: color.line }}>
            <Text style={[type.small, { flexShrink: 1 }]}>{day(l.at)}: {t.label}</Text><Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>{t.amount}</Text>
          </View>); }) : null}
      </>) : null}
    </View>
  );
}
