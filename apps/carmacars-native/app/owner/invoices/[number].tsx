import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { cash, day } from '@/logic/owner-money';
import { openSite } from '@/native';
import { payByCard } from '@/ui/card-pay';
import { color, font, space, type } from '@/theme';
import { Appear, Busy, Button, Card, Failed, Field, H1, Line, Notice, Pair, Row, Screen, Small } from '@/ui/kit';
import { CombineStep, MoneyRow, PayOffline, StatusBadge, type OfflineCard } from '@/ui/owner-money';
import { INVOICE, PAY_FORM } from '../../../../../web/src/features/app-words/owner-money.ts';

// One owner invoice (web app/owner/invoices/[number]/page.tsx) and paying it: by card while card payments are on, else by
// e-Transfer or direct deposit, always with the e-Transfer and deposit details below. The PDF is the site's /files/owner_invoice/<id>.
interface Payment { id: string; method: string; status: string; amount_cents: number; card_last4: string | null; decline: string | null; created_at: string; processed_at: string | null; reference: string | null }
interface Invoice {
  id: string; invoice_number: string; vehicle_name: string; plate: string | null; kind: string; status: string; billing_date: string; issued_at: string | null; due_on?: string | null;
  void_reason?: string | null; replaced_by?: string | null; replaces?: string | null; partly_paid?: boolean; combined_into?: string | null; can_split?: boolean; deducted_cents?: number; payable: boolean; paid_by?: string | null; paid_at: string | null; owner_email: string | null;
  total_cents: number; balance_cents: number; paid_cents: number; hst_cents: number; late_fee_cents: number; company_hst_number: string | null; notes?: string | null;
  days_billed: number | null; days_in_month: number | null; debit?: { paused: boolean; attempt: { status: string } | null } | null;
  lines: Array<{ kind: string; description: string | null; amount_cents: number; quantity?: number; unit_amount_cents?: number; hst?: boolean; note?: string | null }>;
  /** REQ-1023: on a combined invoice (kind combined) each line is one of the owner's invoices */
  payments: Payment[]; manual?: Array<{ payment_id: string | null; voided_at: string | null }>;
}
interface CombinedLine { invoice_number: string; what: string; vehicle_name: string | null; total_cents: number }
interface InvoicePage { invoice: Invoice; card: (OfflineCard & { on: boolean }) | null; trackers_available: boolean; late_fee_rule: string;
  view: { status: string; badge: string; title: string; debit: string | null; methods: Record<string, string> } }
interface Started { provider: 'airwallex' | 'fake' | 'off'; intentId: string; clientSecret: string; amountCents: number }
type Res<T> = Promise<{ ok: true; data: T } | { ok: false; code: string; message: string }>;

export default function InvoiceScreen() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api } = useApp();
  const router = useRouter();
  const pdf = useAct();
  const [thanks, setThanks] = useState(false);
  const r = useLoad<InvoicePage>(`owner.invoice:${number}`, () => api.call('owner.invoice', { params: { number } }) as Res<InvoicePage>);
  if (r.loading) return <Screen grouped><Busy label="Loading the invoice" /></Screen>;
  if (!r.data) return <Failed message={r.error ?? 'This invoice could not be loaded.'} onRetry={r.reload} />;
  const { invoice: i, card, view: w } = r.data;
  const cardOn = card?.on !== false;
  const method = (m: string) => w.methods[m] ?? m;
  const paid = i.payments.find((x) => x.status === 'succeeded');
  const pending = i.payments.find((x) => x.status === 'pending');
  const failed = i.payments.find((x) => x.status === 'failed');
  const reversed = new Set((i.manual ?? []).filter((m) => m.voided_at && m.payment_id).map((m) => m.payment_id!));
  const debit = i.status !== 'paid' ? w.debit : null;
  // REQ-1023: a combined invoice lists invoices, is paid by e-Transfer or deposit, and has no HST of its own
  const combined = i.kind === 'combined';
  const done = (i.paid_cents ?? 0) + (combined ? i.deducted_cents ?? 0 : 0);
  const download = () => void pdf.act('pdf', () => api.call('owner.fileLink', { body: { kind: 'owner_invoice', id: i.id } })).then((x) => { if (x.ok) void openSite((x.data as { url: string }).url); });
  return (
    <Screen grouped onRefresh={r.reload} refreshing={r.refreshing} testID="owner-invoice">
      <Stack.Screen options={{ title: INVOICE.title }} />
      <Appear>
        <Text style={[type.label, { marginBottom: space.xs }]}>{INVOICE.kicker(i.invoice_number)}</Text>
        <H1>{w.title}</H1>
        <Small style={{ marginBottom: space.sm }}>{i.vehicle_name}{i.plate ? INVOICE.plate(i.plate) : ''}{INVOICE.issued(day(i.issued_at ?? i.billing_date))}{i.due_on && !['paid', 'void'].includes(i.status) ? INVOICE.due(day(i.due_on)) : ''}</Small>
        {i.status === 'void' ? <Notice tone="warn" title={INVOICE.voidTitle}>{`${i.void_reason ?? ''}${i.replaced_by ? INVOICE.replacedBy(i.replaced_by) : ''}`}</Notice> : null}
        {i.replaces ? <Small>{INVOICE.replaces(i.replaces)}</Small> : null}
        {i.combined_into ? <Notice testID="invoice-combined-into"><Text onPress={() => router.push(`/owner/invoices/${i.combined_into}` as never)}>{INVOICE.onCombined(i.combined_into)}</Text></Notice> : null}
        <Row style={{ justifyContent: 'space-between', marginVertical: space.sm }}>
          <StatusBadge label={i.partly_paid ? INVOICE.partlyPaid : w.status} badge={w.badge} testID="invoice-status" />
          <Text style={{ color: color.red, fontFamily: font.semi }} onPress={download} testID="invoice-pdf">{INVOICE.pdf}</Text>
        </Row>
        {pdf.error ? <Notice tone="bad">{pdf.error}</Notice> : null}
        {debit ? <Notice>{`${debit}.${i.debit?.attempt?.status === 'scheduled' ? INVOICE.stillPayByCard : ''}`}</Notice> : null}
        {i.debit?.paused && i.status !== 'paid' ? <Notice>{INVOICE.debitPaused}</Notice> : null}
      </Appear>

      <Appear delay={60}>
        <Card testID="invoice-lines">
          <Text style={[type.h3, { marginBottom: space.sm }]}>{combined ? INVOICE.combinedCovers : INVOICE.covers}</Text>
          {combined ? (i.lines as unknown as CombinedLine[]).map((l) => (
            <Pressable key={l.invoice_number} accessibilityRole="link" onPress={() => router.push(`/owner/invoices/${l.invoice_number}` as never)}>
              <MoneyRow amount={cash(l.total_cents)} meta={l.vehicle_name ? [l.vehicle_name] : []} title={`${l.invoice_number}: ${l.what}`} />
            </Pressable>
          )) : i.lines.filter((l) => l.kind !== 'late_fee').map((l, k) => (
            <MoneyRow key={k} amount={cash(l.amount_cents)} meta={l.note ? [l.note] : []}
              title={`${l.description ?? l.kind.replace(/_/g, ' ')}${l.quantity && Number(l.quantity) !== 1 ? ` (${Number(l.quantity)} x ${cash(l.unit_amount_cents ?? 0)})` : ''}${l.hst === false ? INVOICE.noHst : ''}`} />
          ))}
          {combined ? <Small>{INVOICE.combinedHst}</Small> : <Pair k={INVOICE.hst(i.company_hst_number)} v={i.hst_cents ? cash(i.hst_cents) : cash(0)} />}
          {i.late_fee_cents > 0 ? <Pair k={INVOICE.lateFee} v={cash(i.late_fee_cents)} /> : null}
          <Line />
          <Pair k={INVOICE.total} v={cash(i.total_cents)} strong />
          {done > 0 && i.status !== 'paid' ? <Pair k={INVOICE.paidSoFar} v={cash(-done)} /> : null}
          {i.status !== 'paid' ? <Pair k={INVOICE.balance} v={cash(i.balance_cents)} strong /> : null}
          {i.notes ? <Small style={{ marginTop: space.sm }}>{i.notes}</Small> : null}
          {i.kind === 'monthly' && i.days_billed && i.days_in_month && i.days_billed < i.days_in_month ? <Small>{INVOICE.prorated(i.days_billed, i.days_in_month)}</Small> : null}
          <Small style={{ marginTop: space.sm }}>{i.kind === 'upfront' && !r.data.trackers_available ? INVOICE.trackerLater : ''}{INVOICE.dueMonthly(r.data.late_fee_rule)}</Small>
        </Card>
        {i.payments.length ? (
          <Card>
            <Text style={[type.h3, { marginBottom: space.sm }]}>{INVOICE.payments}</Text>
            {i.payments.map((x) => <MoneyRow key={x.id} title={`${method(x.method)}${x.card_last4 ? ` ending ${x.card_last4}` : ''}${x.reference ? ` · ${x.reference}` : ''}`} amount={cash(x.amount_cents)}
              meta={[reversed.has(x.id) ? INVOICE.reversed : x.status === 'succeeded' ? INVOICE.received : x.status === 'pending' ? INVOICE.pending : INVOICE.failed, day(x.processed_at ?? x.created_at)]} />)}
          </Card>
        ) : null}
      </Appear>

      <Appear delay={120}>
        {i.status === 'paid' ? (
          <Card testID="invoice-paid" style={{ backgroundColor: color.okSoft, borderColor: color.ok }}>
            <Text style={[type.h2, { color: color.ok }]}>{thanks ? INVOICE.thanks : INVOICE.paid}</Text>
            {i.paid_by ? <Text style={type.body}>{`${i.paid_by}. ${INVOICE.paidInAll(cash(i.total_cents))}${INVOICE.receipt(i.owner_email)}`}</Text>
              : <Text style={type.body}>{`${cash(i.total_cents)} paid${i.paid_at ? ` on ${day(i.paid_at)}` : ''}${paid ? ` by ${method(paid.method)}${paid.card_last4 ? ` ending ${paid.card_last4}` : ''}${paid.reference ? `, reference ${paid.reference}` : ''}` : ''}.${INVOICE.receipt(i.owner_email)}`}</Text>}
            {i.kind === 'upfront' ? <Small style={{ marginTop: space.sm }}>{INVOICE.upfrontHeld}</Small> : null}
            <Button label={INVOICE.backToPortal} variant="ghost" onPress={() => router.push('/owner' as never)} />
          </Card>
        ) : pending ? (
          <Card testID="invoice-pending">
            <Text style={[type.h3, { marginBottom: space.xs }]}>{INVOICE.processingTitle}</Text>
            <Text style={type.body}>{INVOICE.processing(cash(pending.amount_cents), pending.card_last4)}</Text>
          </Card>
        ) : i.payable && (!cardOn || combined) ? (
          <PayOffline card={card} reference={i.invoice_number} amount={cash(i.balance_cents)} testID="invoice-pay-offline" />
        ) : i.payable ? (
          <Card>
            <Text style={[type.h3, { marginBottom: space.sm }]}>{INVOICE.pay(cash(i.balance_cents))}</Text>
            {failed ? <Notice tone="bad" title={INVOICE.lastFailed}>{failed.decline ?? INVOICE.tryAgain}</Notice> : null}
            <PayForm number={i.invoice_number} amountCents={i.balance_cents} onDone={(ok) => { if (ok) setThanks(true); r.reload(); }} />
          </Card>
        ) : (
          <Card><Text style={[type.h3, { marginBottom: space.xs }]}>{INVOICE.nothingTitle}</Text><Text style={type.body}>{INVOICE.nothing(w.status.toLowerCase())}</Text></Card>
        )}
        {combined && i.can_split ? <CombineStep action="split" id={i.invoice_number} label={INVOICE.split} how={INVOICE.splitHow} yes={INVOICE.splitYes} testID="owner-split" onDone={() => router.replace('/owner/money?tab=invoices' as never)} /> : null}
        {cardOn && !combined ? <PayOffline card={card} reference={i.invoice_number} amount={cash(i.balance_cents || i.total_cents)} title={INVOICE.offlineInstead} testID="invoice-pay-other" /> : null}
      </Appear>
    </Screen>
  );
}

/** Paying by card (OwnerPayForm). The payment starts when the form shows, as on the site. In test mode the card fields are
 *  here; with Airwallex the card goes into Airwallex's own card form, which runs only in a browser: the site's pay form opens
 *  in the in-app browser for that one step, and this screen reads the invoice again when it closes. */
function PayForm({ number, amountCents, onDone }: { number: string; amountCents: number; onDone: (paid: boolean) => void }) {
  const { api, config } = useApp();
  const a = useAct();
  const [cardIn, setCard] = useState({ name: '', number: '', exp: '', cvc: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'wait'; text: string } | null>(null);
  const p = useLoad<Started>(`owner.invoicePay:${number}`, () => api.call('owner.invoicePayStart', { params: { number } }) as Res<Started>);
  const set = (k: keyof typeof cardIn) => (v: string) => { setCard({ ...cardIn, [k]: v }); setErrors((x) => ({ ...x, [k]: '' })); };
  const finish = async (intentId: string) => {
    setMsg({ kind: 'wait', text: PAY_FORM.approved });
    const r = await a.act('finish', () => api.call('owner.invoicePayFinish', { params: { number }, body: { intentId } }));
    const d = r.ok ? (r.data as { ok: boolean; status?: string; message?: string }) : null;
    if (d?.ok && d.status === 'succeeded') { setMsg(null); onDone(true); return; }
    if (d?.ok && d.status === 'pending') { setMsg(null); onDone(false); return; }
    setMsg({ kind: 'error', text: r.ok ? (d?.ok ? d.message ?? PAY_FORM.notThrough : d?.message ?? PAY_FORM.notThrough) : r.message });
  };
  const pay = async () => {
    const s = p.data;
    if (!s) return;
    if (s.provider === 'airwallex') {
      // Airwallex's own native card sheet (src/ui/card-pay.ts): the card never touches the app; the server then reads the
      // payment from Airwallex before recording it (owner.invoicePayFinish, the site's finalizeInvoicePayment)
      setMsg(null);
      const done = await payByCard(s.clientSecret, s.amountCents, config?.card_wallets);
      if (done.kind === 'cancelled') return;
      if (done.kind === 'error') { setMsg({ kind: 'error', text: done.message }); return; }
      if (done.kind === 'processing') { onDone(false); return; }
      if (done.kind === 'paid') { await finish(done.intentId); return; }
    }
    if (s.provider !== 'fake') {
      // the site's own pay form for this invoice, then this screen reads the invoice again
      await openSite(`/owner/invoices/${encodeURIComponent(number)}`, config?.site_url);
      onDone(false);
      return;
    }
    const fe: Record<string, string> = {};
    if (!cardIn.name.trim()) fe.name = PAY_FORM.errName;
    if (cardIn.number.replace(/\D/g, '').length < 13) fe.number = PAY_FORM.errNumber;
    if (!/^\d{2}\s*\/\s*\d{2}$/.test(cardIn.exp)) fe.exp = PAY_FORM.errExp;
    if (!/^\d{3,4}$/.test(cardIn.cvc)) fe.cvc = PAY_FORM.errCvc;
    setErrors(fe);
    if (Object.keys(fe).length) return;
    setMsg(null);
    const c = await a.act('pay', () => api.call('owner.invoicePayFake', { params: { number }, body: { intentId: s.intentId, card: cardIn.number, name: cardIn.name, exp: cardIn.exp } }));
    if (!c.ok) { setMsg({ kind: 'error', text: c.message }); return; }
    const d = c.data as { status: string; error: string | null };
    if (d.status !== 'succeeded') { setMsg({ kind: 'error', text: d.error ?? PAY_FORM.declined }); return; }
    await finish(s.intentId);
  };
  const started = p.data;
  return (
    <View>
      <Small style={{ marginBottom: space.sm }}>{PAY_FORM.lead}</Small>
      {p.loading ? <Busy rows={1} label={PAY_FORM.waitLoad} /> : null}
      {!p.loading && !started ? <Notice tone="bad">{p.error ?? PAY_FORM.noLoad}</Notice> : null}
      {started?.provider === 'fake' ? (
        <View testID="fake-card">
          <Small style={{ marginBottom: space.sm }}>{PAY_FORM.test}</Small>
          <Field label={PAY_FORM.name} value={cardIn.name} onChangeText={set('name')} error={errors.name} autoComplete="cc-name" />
          <Field label={PAY_FORM.number} value={cardIn.number} onChangeText={set('number')} error={errors.number} keyboardType="number-pad" autoComplete="cc-number" placeholder="1234 1234 1234 1234" />
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label={PAY_FORM.exp} value={cardIn.exp} onChangeText={set('exp')} error={errors.exp} keyboardType="number-pad" autoComplete="cc-exp" placeholder="MM / YY" /></View>
            <View style={{ flex: 1 }}><Field label={PAY_FORM.cvc} value={cardIn.cvc} onChangeText={set('cvc')} error={errors.cvc} keyboardType="number-pad" autoComplete="cc-csc" placeholder="123" /></View>
          </Row>
        </View>
      ) : null}
      {msg ? <Notice tone={msg.kind === 'wait' ? 'warn' : 'bad'}>{msg.text}</Notice> : null}
      <Button label={a.busy ? PAY_FORM.sending : INVOICE.pay(cash(started?.amountCents ?? amountCents))} busy={!!a.busy} disabled={!started} hint={!started ? PAY_FORM.waitLoad : undefined} onPress={() => void pay()} testID="invoice-pay" />
      <Small>{PAY_FORM.lock}</Small>
    </View>
  );
}
