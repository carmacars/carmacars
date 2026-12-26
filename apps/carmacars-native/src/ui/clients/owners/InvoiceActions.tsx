// Mirrors web/src/features/owner-billing/InvoiceActions.tsx (InvoiceActions).
import { useState } from 'react';
import { View } from 'react-native';
import { Appear, Button, Check, Field, Notice, Row, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { space } from '@/theme';
import type { ClientComp } from '../types';
import { ask, Pick, Problem, Sheet, toCents, torontoToday, useAct } from './lib';

// What an Admin does with one owner invoice: issue a draft, void with a reason (and make the corrected one), a credit
// note for a paid one, send the email again, record a payment made outside the platform.
const OUTSIDE_METHODS: Array<[string, string]> = [['e_transfer', 'e-Transfer'], ['cash', 'Cash'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer'], ['card_outside', 'Card, outside the platform']];

export const InvoiceActions: ClientComp<{ id: string; number: string; status?: string; can: { issue: boolean; void: boolean; credit: boolean; resend: boolean; record_payment?: boolean }; paths?: string[] }> = ({ p, ctx }) => {
  const { id, number, can } = p;
  const status = p.status ?? 'issued';
  const a = useAct<Record<string, unknown>>();
  const [mode, setMode] = useState<'' | 'void' | 'credit' | 'paid'>('');
  const [reason, setReason] = useState('');
  const [reissue, setReissue] = useState(true);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [pay, setPay] = useState({ method: 'e_transfer', received_on: torontoToday(), reference: '', note: '', amount: '', receipt: false });
  const all = [...(p.paths ?? []), `/admin/invoices/${number}`];
  const toggle = (m: 'void' | 'credit' | 'paid') => setMode(mode === m ? '' : m);
  return (
    <View testID="invoice-actions" style={{ gap: space.sm }}>
      <Wrap>
        {can.issue ? <Button label="Issue and email" disabled={a.pending} testID="invoice-issue" onPress={async () => {
          if (await ask(`Issue ${number}? The owner is emailed and it cannot be edited after.`, '', 'Issue')) void a.fn('issueInvoice', { id, paths: all, email: true }, (r) => { if (r.ok) { setNote('Issued. The owner was emailed.'); ctx.reload(); } });
        }} /> : null}
        {can.issue ? <Button variant="outline" label="Issue without email" disabled={a.pending} testID="invoice-issue-quiet" onPress={async () => {
          if (await ask(`Issue ${number} without emailing the owner? Use it for a bill already paid outside the platform, then record the payment below. It cannot be edited after.`, '', 'Issue')) void a.fn('issueInvoice', { id, paths: all, email: false }, (r) => { if (r.ok) { setNote('Issued without an email.'); ctx.reload(); } });
        }} /> : null}
        {(can.issue || can.record_payment) ? <Button variant="outline" label="Already paid outside the platform" onPress={() => toggle('paid')} testID="invoice-paid-outside-open" /> : null}
        {can.resend ? <Button variant="outline" label="Resend email" disabled={a.pending} testID="invoice-resend" onPress={() => void a.fn('resendInvoice', { id, paths: all }, (r) => { if (r.ok) { setNote('The invoice email was sent again.'); ctx.reload(); } })} /> : null}
        {can.void ? <Button variant="outline" label="Void" onPress={() => toggle('void')} testID="invoice-void-open" /> : null}
        {can.credit ? <Button variant="outline" label="Credit note" onPress={() => toggle('credit')} testID="invoice-credit-open" /> : null}
        <Button variant="outline" label="PDF" onPress={() => ctx.open(`/files/owner_invoice/${id}`)} testID="invoice-pdf" />
      </Wrap>
      {mode === 'paid' ? <Appear><Sheet testID="invoice-paid-outside">
        <Small>{status === 'draft' ? 'The invoice is issued without an email, then the payment is recorded. ' : ''}The owner gets no invoice email{pay.receipt ? '' : ' and no receipt'}.</Small>
        <Pick label="Paid by" value={pay.method} onChange={(v) => setPay({ ...pay, method: v })} options={OUTSIDE_METHODS} error={a.err('method')} testID="invoice-paid-method" />
        <WhenField label="Date paid" mode="date" value={pay.received_on} onChange={(v) => setPay({ ...pay, received_on: v })} error={a.err('received_on')} testID="invoice-paid-date" />
        <Field label={pay.method === 'cheque' ? 'Cheque number' : 'Reference'} value={pay.reference} onChangeText={(v) => setPay({ ...pay, reference: v })} error={a.err('reference')} testID="invoice-paid-ref" />
        <Field label="Amount ($)" value={pay.amount} onChangeText={(v) => setPay({ ...pay, amount: v })} error={a.err('amount')} keyboardType="decimal-pad" placeholder="Empty: the full balance" />
        <Field label="Note (optional)" value={pay.note} onChangeText={(v) => setPay({ ...pay, note: v })} />
        <Check sw label="Email the owner a receipt" on={pay.receipt} onChange={(v) => setPay({ ...pay, receipt: v })} testID="invoice-paid-receipt" />
        <Button label={a.pending ? 'Recording' : status === 'draft' ? 'Issue quietly and record as paid' : 'Record as paid'} busy={a.pending} testID="invoice-paid-go"
          onPress={() => void a.fn('payInvoiceOutside', { id, input: pay, status, paths: all }, (r) => { if (r.ok) { setMode(''); setNote(status === 'draft' ? 'Issued without an email and recorded as paid.' : 'Recorded as paid.'); ctx.reload(); } })} />
      </Sheet></Appear> : null}
      {mode === 'void' ? <Appear><Sheet>
        <Field label="Reason (the owner reads it)" value={reason} onChangeText={setReason} error={a.err('reason')} multiline testID="invoice-void-reason" />
        <Check sw label="Make a corrected invoice from it (a draft to edit, then issue)" on={reissue} onChange={setReissue} testID="invoice-void-reissue" />
        <Small>An issued invoice is never changed: it is voided, its scheduled debit is cancelled, and the owner is told. Nothing paid can be on it.</Small>
        <Button label={a.pending ? 'Voiding' : 'Void the invoice'} busy={a.pending} testID="invoice-void-send" onPress={() => void a.fn('voidInvoice', { id, reason, reissue, paths: all }, (r) => {
          if (!r.ok) return; setMode('');
          const n = (r.data as { replacement_number?: string | null }).replacement_number;
          if (n) ctx.open(`/admin/invoices/${n}?replaces=${number}`); else { setNote('Voided.'); ctx.reload(); }
        })} />
      </Sheet></Appear> : null}
      {mode === 'credit' ? <Appear><Sheet>
        <Field label="Amount to credit, before HST ($)" value={amount} onChangeText={setAmount} error={a.err('amount')} keyboardType="decimal-pad" />
        <Field label="Reason (the owner reads it)" value={reason} onChangeText={setReason} error={a.err('reason')} />
        <Small>It is added to the owner&apos;s next payout.</Small>
        <Row><Button label="Issue the credit note" busy={a.pending} onPress={() => void a.fn('creditNote', { id, amountCents: toCents(amount), reason, paths: all }, (r) => { if (r.ok) { setMode(''); ctx.open(`/admin/invoices/${(r.data as { invoice_number: string }).invoice_number}`); } })} /></Row>
      </Sheet></Appear> : null}
      <Problem res={a.res} />
      {note ? <View testID="invoice-action-done"><Notice tone="ok">{note}</Notice></View> : null}
    </View>
  );
};
