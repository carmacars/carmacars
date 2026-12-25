import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Field, Notice } from '@/ui/kit';
import type { ClientCtx } from '../types';
import { cents as dollarsToCents, fmt, ownerUseStateWords, tipShareWords, today, when, type OwnerUse, type TipRow } from './pure';
import { B, Btn, DateBox, Msg, Panel, Pick, refusal, Small, Toggle, Tone, useMoneyAct, useRun, type MsgState } from './parts';

// REQ-842: the parts of the Money tab the website keeps in their own files: web/src/features/money/CardTools.tsx,
// BookingTips.tsx and OwnerUseCharges.tsx.


// ---------------------------------------------------------------- CardTools.tsx
export interface CardRule { required: boolean; overridden?: boolean; override_reason?: string | null; brand?: string | null; last4?: string | null }
export interface CardToolsProps {
  booking: string; parts: Array<{ covers: string; open_cents: number }>; deposit_cents: number; depositTaken: boolean;
  rule: CardRule | null; isAdmin: boolean; mayRecord: boolean; mayCollect: boolean; only?: 'rental' | 'deposit';
}
const cardWords = (r: CardRule | null) => (r?.last4 ? `${(r.brand ?? 'card').replace(/^\w/, (c) => c.toUpperCase())} ending ${r.last4}` : 'the coverage card');
type Lookup = { status: string; amount_cents: number; capturable_cents: number; last4: string | null; brand: string | null };
const foundWords = (v: Lookup) => `Found: ${v.status === 'requires_capture' ? `a hold of ${fmt(v.capturable_cents)}` : `${fmt(v.amount_cents)} ${v.status === 'succeeded' ? 'paid' : v.status.replace(/_/g, ' ')}`}${v.last4 ? ` on ${v.brand ?? 'card'} ending ${v.last4}` : ''}.`;

export function CardTools({ x, ctx }: { x: CardToolsProps; ctx: ClientCtx }) {
  const { fn } = useMoneyAct();
  const [open, setOpen] = useState<'' | 'card' | 'override' | 'link'>('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [pending, run] = useRun();
  const openRental = x.parts.filter((p) => p.covers !== 'later').reduce((t, p) => t + Math.max(p.open_cents, 0), 0);
  const blankRec = () => ({ covers: openRental > 0 ? 'both' : 'later', amount: '', last4: '', brand: '', source: 'dashboard', payment_id: '', received_on: today(), note: '', same_card: false });
  const [rec, setRec] = useState(blankRec);
  const [found, setFound] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [link, setLink] = useState({ id: '', same_card: false, note: '' });
  const [linkSeen, setLinkSeen] = useState<string | null>(null);
  const linkAs: 'rental' | 'deposit' = x.only === 'deposit' ? 'deposit' : 'rental';
  const rule = x.rule?.required ? x.rule : null;
  const ruleApplies = (covers: string) => !!rule && !rule.overridden && ['rental', 'fees', 'both', 'balance'].includes(covers);
  const done = (ok: boolean, text: string) => { setMsg({ ok, text }); if (ok) { setOpen(''); ctx.reload(); } };
  const toggle = (o: typeof open) => setOpen(open === o ? '' : o);
  if (!x.mayRecord && !x.mayCollect && !rule && !x.isAdmin) return null;
  return (
    <View testID="card-tools">
      {rule && x.only !== 'deposit' ? <Notice tone={rule.overridden ? 'info' : 'warn'}>
        <Text style={type.body}>{rule.overridden ? `Another card or method is allowed for this rental: ${rule.override_reason ?? ''}` : `Credit card coverage: the whole rental is paid on ${cardWords(rule)}. Another card or method is refused.`}</Text>
        {x.isAdmin && !rule.overridden ? <Btn kind="quiet" label="Allow another card" onPress={() => toggle('override')} testID="card-rule-override" /> : null}
      </Notice> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {x.only !== 'deposit' && x.mayRecord ? <Btn kind="ghost" label="Record card payment" onPress={() => toggle('card')} testID="ct-record-open" /> : null}
      {x.isAdmin && (linkAs === 'rental' || (x.deposit_cents > 0 && !x.depositTaken)) ? <Btn kind="ghost" label="Link a payment taken outside the platform" onPress={() => toggle('link')} testID={`ct-link-open-${linkAs}`} /> : null}
      </View>

      {open === 'override' ? <View testID="ct-override">
        <Field label="Reason (10 characters or more, kept on the booking)" value={why} onChangeText={setWhy} testID="ct-why" />
        <Btn label="Allow" disabled={pending} busy={pending} onPress={() => run(async () => { const r = await fn('money.allowOtherCard', { booking: x.booking, reason: why }); done(r.ok, r.ok ? 'Another card or method is allowed for this rental.' : refusal(r)); })} />
      </View> : null}

      {open === 'link' ? <View testID="ct-link">
        <Small muted>{linkAs === 'deposit'
          ? 'A deposit taken in the Airwallex dashboard or through a payment link. A hold waiting to be captured is kept as held (settle it as any hold); a charged deposit is kept as captured. It must be the whole deposit.'
          : 'A charge taken in the Airwallex dashboard or through a payment link. The processor gives the amount and the card; it may not be more than is open for the rental and fees.'}</Small>
        <Field label="Payment id (int_ from Airwallex)" value={link.id} placeholder="int_..." autoCapitalize="none" autoCorrect={false} onChangeText={(v) => { setLink({ ...link, id: v.trim() }); setLinkSeen(null); }} testID="ct-link-id" />
        <Btn kind="quiet" label="Look up" disabled={pending || !link.id} why={!link.id ? 'Paste the payment id first' : null} testID="ct-link-lookup" onPress={() => run(async () => {
          const r = await fn<Lookup>('money.lookupCardPayment', { booking: x.booking, id: link.id });
          if (!r.ok) { setLinkSeen(null); setMsg({ ok: false, text: refusal(r) }); return; }
          setLinkSeen(foundWords(r.data));
        })} />
        {linkSeen ? <Small>{linkSeen}</Small> : null}
        <Field label="Note (optional)" value={link.note} onChangeText={(v) => setLink({ ...link, note: v })} />
        {linkAs === 'rental' && ruleApplies('both') ? <Toggle label={`This is the same card as the coverage card (${cardWords(rule)})`} on={link.same_card} onChange={(v) => setLink({ ...link, same_card: v })} /> : null}
        <Btn label={pending ? 'Linking' : linkAs === 'deposit' ? 'Link as the deposit' : 'Link as a rental payment'} disabled={pending || !link.id} why={!link.id ? 'Paste the payment id first' : null} testID="ct-link-save" onPress={() => { setMsg(null); run(async () => {
          const r = await fn<{ held?: boolean; captured?: boolean; confirmed?: boolean }>('money.linkCardPayment', { booking: x.booking, id: link.id, as: linkAs, same_card: link.same_card, note: link.note });
          if (r.ok) { setLink({ id: '', same_card: false, note: '' }); setLinkSeen(null); }
          done(r.ok, r.ok ? (r.data.held ? 'Linked: the deposit is held on the card.' : r.data.captured ? 'Linked: the deposit was charged and is kept as captured.' : `Linked as a rental payment.${r.data.confirmed ? ' The booking is confirmed.' : ''}`) : refusal(r));
        }); }} />
      </View> : null}

      {open === 'card' ? <View testID="ct-record">
        <Small muted>A card taken in the Airwallex dashboard or on a card reader, outside this site. A deposit hold needs its payment id, so it can be captured or released from Settle the deposit.</Small>
        <Pick label="For" value={rec.covers} onChange={(v) => setRec({ ...rec, covers: v })} testID="ct-covers"
          options={[['both', 'Rental and fees'], ['rental', 'Rental'], ['fees', 'Fees'], ['later', 'Later charges'], ['deposit', 'Deposit hold']]} />
        <Pick label="Taken" value={rec.source} onChange={(v) => setRec({ ...rec, source: v })} testID="ct-source"
          options={[['dashboard', 'In the Airwallex dashboard or a payment link'], ['reader', 'On a card reader']]} />
        <Field label="Last 4 digits" keyboardType="number-pad" maxLength={4} value={rec.last4} onChangeText={(v) => setRec({ ...rec, last4: v.replace(/\D/g, '') })} testID="ct-last4" />
        <Field label="Amount ($)" keyboardType="decimal-pad" value={rec.amount} onChangeText={(v) => setRec({ ...rec, amount: v })} placeholder={rec.covers === 'deposit' ? (x.deposit_cents / 100).toFixed(2) : ''} testID="ct-amount" />
        <Field label="Payment id (optional for a payment: int_ from Airwallex)" value={rec.payment_id} placeholder="int_..." autoCapitalize="none" autoCorrect={false} onChangeText={(v) => { setRec({ ...rec, payment_id: v.trim() }); setFound(null); }} testID="ct-sid" />
        <Btn kind="quiet" label="Look up" disabled={pending || !rec.payment_id} why={!rec.payment_id ? 'Add the payment id first' : null} testID="ct-lookup" onPress={() => run(async () => {
          const r = await fn<Lookup>('money.lookupCardPayment', { booking: x.booking, id: rec.payment_id });
          if (!r.ok) { setFound(null); setMsg({ ok: false, text: refusal(r) }); return; }
          const v = r.data;
          setFound(foundWords(v));
          setRec((s) => ({ ...s, last4: s.last4 || (v.last4 ?? ''), brand: v.brand ?? s.brand, amount: s.amount || ((v.status === 'requires_capture' ? v.capturable_cents : v.amount_cents) / 100).toFixed(2) }));
        })} />
        {found ? <Small>{found}</Small> : null}
        {rec.covers !== 'deposit' ? <DateBox label="Paid on" value={rec.received_on} onChange={(v) => setRec({ ...rec, received_on: v > today() ? today() : v })} /> : null}
        <Field label="Note (optional)" value={rec.note} onChangeText={(v) => setRec({ ...rec, note: v })} />
        {ruleApplies(rec.covers) ? <Toggle label={`This is the same card as the coverage card (${cardWords(rule)})`} on={rec.same_card} onChange={(v) => setRec({ ...rec, same_card: v })} testID="ct-same" /> : null}
        <Btn label={pending ? 'Saving' : 'Record it'} disabled={pending} testID="ct-record-save" onPress={() => run(async () => {
          if (rec.amount.trim() && dollarsToCents(rec.amount) === null) { done(false, 'Type the amount as a number, like 120.50.'); return; }
          const r = await fn<{ confirmed?: boolean; held?: boolean }>('money.recordCardPayment', { booking: x.booking, covers: rec.covers, amount_cents: dollarsToCents(rec.amount), last4: rec.last4, brand: rec.brand, source: rec.source,
            payment_id: rec.payment_id || null, received_on: rec.received_on, note: rec.note, same_card: rec.same_card });
          if (r.ok) { setRec(blankRec()); setFound(null); }
          done(r.ok, r.ok ? (r.data.held ? 'Deposit hold recorded: it is held on the card.' : `Recorded.${r.data.confirmed ? ' The booking is confirmed.' : ''}`) : refusal(r));
        })} />
      </View> : null}
      <Msg msg={msg} />
    </View>
  );
}

// ---------------------------------------------------------------- BookingTips.tsx
const TIP_METHOD: Record<string, string> = { card: 'Card', cash: 'Cash', e_transfer: 'e-Transfer' };
export function BookingTips({ ctx, booking, tips, mayRecord, isAdmin, status, pledged = null }: { ctx: ClientCtx; booking: string; tips: TipRow[]; mayRecord: boolean; isAdmin: boolean; status: string;
  pledged?: { amount_cents: number; method: 'e_transfer' | 'cash' } | null }) {
  const { offers } = useMoneyAct();
  const [pending, run] = useRun();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ second: false, method: pledged?.method ?? 'cash', amount: pledged ? (pledged.amount_cents / 100).toFixed(2) : '', reference: '', received_on: today() });
  const [msg, setMsg] = useState<MsgState>(null);
  const paid = tips.filter((t) => t.status === 'paid');
  const total = paid.reduce((a, t) => a + t.amount_cents, 0);
  const canTip = ['pending_payment', 'confirmed', 'on_rent', 'returned', 'closed'].includes(status);
  const amount = dollarsToCents(f.amount);
  const why = !amount || amount <= 0 ? 'Enter the amount of the tip first.' : f.method === 'e_transfer' && f.reference.trim().length < 3 ? 'Enter the e-Transfer reference first.' : '';
  const record = () => run(async () => {
    const r = await offers('record_booking_payment', { booking, covers: 'tip', method: f.method, amount_cents: amount, reference: f.reference, received_on: f.received_on, second: f.second });
    setMsg({ ok: r.ok, text: r.ok ? `Tip of ${fmt(amount ?? 0)} recorded. Thank you to the team!` : refusal(r) });
    if (r.ok) { setOpen(false); setF({ ...f, amount: '', reference: '', second: false }); ctx.reload(); }
  });
  const split = (tip: TipRow, staffId: string | null, name: string) => run(async () => {
    const r = await offers('tip_split_set', { tip: tip.id, reason: `All to ${name} (Admin)`, shares: [{ staff_id: staffId, amount_cents: tip.amount_cents }] });
    setMsg({ ok: r.ok, text: r.ok ? 'Split changed.' : refusal(r) });
    if (r.ok) ctx.reload();
  });
  const reset = (tip: TipRow) => run(async () => {
    const r = await offers('tip_split_set', { tip: tip.id, reset: true });
    setMsg({ ok: r.ok, text: r.ok ? 'Back to the usual split.' : refusal(r) });
    if (r.ok) ctx.reload();
  });
  return (
    <Panel title="Tips" aside={paid.length ? `${fmt(total)} in all` : 'None yet'} testID="bm-tips">
      <Small muted>A tip goes half to the salesperson and half to the staff member at the handover (CarmaCars keeps the half with no staff member; one person who did both gets it all).</Small>
      {pledged ? <Notice tone="warn"><Text style={[type.body, { color: color.warn }]}><B>The renter chose a tip of {fmt(pledged.amount_cents)}, {pledged.method === 'cash' ? 'in cash at handover' : 'by e-Transfer'}.</B> {pledged.method === 'cash' ? 'When you receive it, press Record a tip.' : 'Sent with the rental, Confirm received records it. Sent on its own, press Record a tip.'}</Text></Notice> : null}
      {newestFirst(tips, 'paid_at').map((t) => (
        <View key={t.id} style={{ marginBottom: space.sm }}>
          <Text style={type.small}><B>{fmt(t.amount_cents)}</B> by {TIP_METHOD[t.method] ?? t.method}{t.paid_at ? `, ${when(t.paid_at)}` : ''}{t.reference ? ` (${t.reference})` : ''}{t.status === 'voided' ? ': voided' : ''}
            {t.status === 'paid' ? `: ${tipShareWords(t.shares ?? [], fmt)}${t.split_by_admin ? ' (split by an Admin)' : ''}` : ''}</Text>
          {isAdmin && t.status === 'paid' ? <View>
            {(t.shares ?? []).filter((s) => s.staff_id).map((s) => <Btn key={s.staff_id} kind="quiet" label={`All to ${s.name}`} disabled={pending} onPress={() => split(t, s.staff_id, s.name)} />)}
            <Btn kind="quiet" label="All to CarmaCars" disabled={pending} onPress={() => split(t, null, 'CarmaCars')} />
            {t.split_by_admin ? <Btn kind="quiet" label="Back to the usual split" disabled={pending} onPress={() => reset(t)} /> : null}
          </View> : null}
        </View>))}
      {mayRecord && canTip ? <Btn kind="ghost" label="Record a tip" onPress={() => setOpen(!open)} testID="bm-tip-open" /> : null}
      {open ? <View testID="bm-tip-form">
        <Pick label="Paid by" value={f.method} onChange={(v) => setF({ ...f, method: v as 'cash' | 'e_transfer' })} options={[['cash', 'Cash'], ['e_transfer', 'e-Transfer']]} testID="bm-tmethod" />
        <Field label="Amount ($)" keyboardType="decimal-pad" value={f.amount} onChangeText={(v) => setF({ ...f, amount: v })} testID="bm-tamount" />
        <Field label={`Reference${f.method === 'e_transfer' ? '' : ' (optional)'}`} value={f.reference} onChangeText={(v) => setF({ ...f, reference: v })} testID="bm-tref" />
        <DateBox label="Received on" value={f.received_on} onChange={(v) => setF({ ...f, received_on: v > today() ? today() : v })} />
        <Toggle label="A second tip (the renter tipped again)" on={f.second} onChange={(v) => setF({ ...f, second: v })} testID="bm-tsecond" />
        <Btn label={pending ? 'Working' : 'Record the tip'} disabled={pending || !!why} why={why || null} busy={pending} onPress={() => { if (!why) record(); }} testID="bm-tip-go" />
      </View> : null}
      <Msg msg={msg} />
    </Panel>
  );
}

// ---------------------------------------------------------------- OwnerUseCharges.tsx
const day = (d: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${d.slice(0, 10)}T12:00:00Z`));
export function OwnerUseCharges({ data, isAdmin, ctx }: { data: OwnerUse; isAdmin: boolean; ctx: ClientCtx }) {
  const open = data.invoices.reduce((a, i) => a + Math.max(i.balance_cents, 0), 0);
  return (
    <Panel title="Charges billed to the owner" aside={data.invoices.length ? (open > 0 ? `${fmt(open)} open` : 'All paid') : 'None yet'} testID="bm-owner-use">
      <Small muted>This is an Owner Booking: its charges go to the owner, never to a renter. The card on file is charged at once; if that fails the owner is sent the invoice with a pay link, and anything unpaid is deducted from the next statement (at 7 days or the statement cut-off, whichever comes first).</Small>
      {!data.on ? <Notice tone="warn">Billing owner-use charges is off in Program settings: nothing is billed by itself.</Notice> : null}
      {data.waiting.length > 0 ? <View testID="bm-ou-waiting">
        <Text style={type.label}>Waiting for evidence</Text>
        {data.waiting.map((w) => <Text key={w.id} style={type.small}><B>{fmt(w.amount_cents)}</B> {w.description}{w.missing?.length ? `: needs ${w.missing.join(', ').replace(/_/g, ' ')}` : ''}</Text>)}
      </View> : null}
      {data.invoices.length === 0 && data.waiting.length === 0 ? <Small>No charges on this booking yet. Any charge added after the return is billed to the owner here.</Small> : null}
      {data.invoices.map((i) => {
        const s = ownerUseStateWords(i, day);
        return (
          <View key={i.id} style={{ gap: space.xs, marginTop: space.sm }} testID="bm-ou-invoice">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
              {isAdmin ? <Btn kind="quiet" label={`Invoice ${i.invoice_number}`} onPress={() => ctx.open(`/admin/invoices/${encodeURIComponent(i.invoice_number)}`)} /> : <Text style={type.label}>Invoice {i.invoice_number}</Text>}
              <Tone label={s.word} tone={s.warn ? 'amber' : 'light'} testID="bm-ou-state" />
            </View>
            {i.lines.map((l, n) => <Text key={n} style={type.small}><B>{fmt(l.amount_cents)}</B> {l.description}{l.note ? ` (${l.note})` : ''}</Text>)}
            <Text style={type.small}>Total {fmt(i.total_cents)}{i.balance_cents > 0 ? `, ${fmt(i.balance_cents)} open` : ''}{i.issued_on ? `, issued ${day(i.issued_on)}` : ''}.</Text>
            <Text style={[type.small, s.warn && { color: color.muted }]} testID="bm-ou-text">{s.text}</Text>
          </View>);
      })}
    </Panel>
  );
}
