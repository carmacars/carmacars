import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { AccountResponses } from '@/logic/account/shared';
import { longDate } from '@/logic/book/dates';
import { cents } from '@/logic/account/words';
import { openSite } from '@/native';
import { color, font, space, type } from '@/theme';
import { Busy, Button, Failed, Screen, Small } from '@/ui/kit';
import { CopyButton, Section } from '@/ui/account/parts';

// REQ-978: an invoice to anyone by its private link (/pay/invoice/[token]): what it is for, its PDF, then the card in the
// payment processor's own form on the site, as a pay link (REQ-689), or an e-Transfer or cheque. The link is the key.
export default function InvoiceLink() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api, config } = useApp();
  const r = useLoad<AccountResponses['link.invoice']>(`link:invoice:${token}`, () => api.call('link.invoice', { params: { token } }));
  const bar = <Stack.Screen options={{ title: 'Pay your invoice' }} />;
  if (r.loading) return <Screen>{bar}<Busy label="Opening your invoice" /></Screen>;
  if (!r.data) return <Screen>{bar}<Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const i = r.data.invoice;
  const site = (path: string) => openSite(path, config?.site_url);
  if (!i) return (
    <Screen testID="invoice-closed">{bar}
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>This invoice is not open</Text>
      <Text style={type.body}>The link may be old, or the invoice was replaced. Reply to the invoice email and we will help.</Text>
    </Screen>
  );
  const owed = i.balance_cents > 0;
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="invoice-pay">{bar}
      <Text style={[type.eyebrow, { color: color.red }]}>Invoice {i.number}</Text>
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.xs }]}>{owed ? `${cents(i.balance_cents)} due` : 'Paid, thank you'}</Text>
      <Small style={{ marginBottom: space.md }}>For {i.to_name}{i.due_on ? `. Due ${longDate(i.due_on)}` : ''}.</Small>
      <Section>
        {i.lines.map((l, n) => <Line key={n} k={l.text} v={cents(l.amount_cents)} />)}
        <View style={{ height: 1, backgroundColor: color.hair, marginVertical: space.sm }} />
        <Line k="Before HST" v={cents(i.subtotal_cents)} />
        <Line k="HST" v={cents(i.hst_cents)} />
        <Line k="Total" v={cents(i.total_cents)} strong />
        {i.deposit_cents > 0 ? <Line k="Your deposit" v={`-${cents(i.deposit_cents)}`} /> : null}
        {i.received_cents > 0 ? <Line k="Received" v={cents(i.received_cents)} /> : null}
        {i.deposit_cents > 0 && owed ? <Line k="Left to pay" v={cents(i.balance_cents)} strong /> : null}
        <Button variant="text" label="Open the invoice (PDF)" style={{ alignSelf: 'flex-start' }} onPress={() => void site(`/api/partner-invoice/${encodeURIComponent(token)}`)} />
      </Section>
      {i.card ? <Button label={`Pay ${cents(i.balance_cents)}`} testID="invoice-open" onPress={() => void site(`/pay/invoice/${encodeURIComponent(token)}`).then(r.reload)} /> : null}
      {owed ? <Section testID="invoice-other-ways">
        <Text style={type.body}>{i.card ? 'Or pay' : 'Pay'} by Interac e-Transfer{i.etransfer ? ` to ${i.etransfer}` : ''}, or by cheque payable to {i.payee.replace(/\.?$/, '.')} Please quote invoice {i.number}.</Text>
        {i.etransfer ? <CopyButton text={i.etransfer} label="Copy the e-Transfer email" /> : null}
      </Section> : null}
      {i.card ? <Small>The card is entered in our payment processor&apos;s secure form. CarmaCars never sees or keeps the card number.</Small> : null}
    </Screen>
  );
}

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  const t = [type.body, { color: color.ink, fontFamily: strong ? font.semi : font.text }];
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, marginBottom: space.xs }}><Text style={[t, { flexShrink: 1 }]}>{k}</Text><Text style={t}>{v}</Text></View>;
}
