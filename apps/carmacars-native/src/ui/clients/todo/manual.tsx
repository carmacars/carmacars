import { newestFirst } from '@/ui/clients/common/rules';
import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Badge, Button, Card, Field, Notice, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ActResult } from '@/api/portal';
import type { ClientComp, ClientCtx } from '../types';
import { Buttons, cents2, Pick, useCall } from './parts';
import { FilePick, wire, type Picked } from '../common/pick';
import { CarList } from '../common/car-filter';

// Payments received another way and signatures on paper (migration 0044; web features/manual/ManualRecords.tsx): the
// forms Admins and staff use, and the lists of what was recorded, each with its undo (void, with a reason).
// The Proof of a payment and the Scan of a paper signature are photos from the phone (common/pick.tsx); a PDF is sent
// from the website.
const METHODS: Array<[string, string]> = [['e_transfer', 'e-Transfer'], ['cheque', 'Cheque'], ['cash', 'Cash'], ['bank_transfer', 'Bank transfer'], ['other', 'Other']];
const PURPOSES: Array<[string, string]> = [['post_rental', 'Charges after the rental'], ['booking_total', 'The booking total'], ['extension', 'An extension'], ['toll_ticket', 'A toll or ticket'], ['damage', 'Damage'], ['deductible', 'The deductible'], ['other', 'Something else']];
const REF_HINT: Record<string, string> = { e_transfer: 'The e-Transfer reference number.', cheque: 'The cheque number.', bank_transfer: 'The bank transfer reference.', cash: 'A receipt number, if you gave one (optional).', other: 'Any reference (optional).' };
const day = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)) : '');
type Res<T> = ActResult<T> | null;
const fe = <T,>(res: Res<T>, k: string) => (res && !res.ok ? res.fieldErrors?.[k] : undefined);
const Problem = <T,>({ res }: { res: Res<T> }) => (res && !res.ok ? <Notice tone="bad">{res.message}</Notice> : null);

/** Record a payment received another way on an owner invoice (invoice) or a renter booking (booking). */
export const ManualPaymentForm: ClientComp<{ prefix?: string; invoice?: string; booking?: string; number: string; balance: number; today: string; refresh?: string[]; purpose?: string; settlesPayment?: string; label?: string; startOpen?: boolean }> = ({ p, ctx }) => {
  const { invoice, booking, number, balance, today, refresh = [], purpose, settlesPayment, label = 'Record payment', startOpen = false, prefix = 'adm-off' } = p;
  const { pending, run } = useCall();
  const [res, setRes] = useState<Res<{ invoice_status: string | null; balance_cents: number | null; repeat: boolean }>>(null);
  const [open, setOpen] = useState(startOpen);
  const [method, setMethod] = useState('e_transfer');
  const [forWhat, setFor] = useState('post_rental');
  const [on, setOn] = useState(today);
  const [file, setFile] = useState<Picked | null>(null);
  const [ref, setRef] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  if (!open) return <Button label={label} variant="outline" onPress={() => setOpen(true)} testID={prefix === 'adm-off' ? `offline-${number}` : `${prefix}-${number}`} />;
  const askPurpose = !!booking && !purpose && !settlesPayment;
  const submit = async () => {
    const r = await run((act) => act<{ invoice_status: string | null; balance_cents: number | null; repeat: boolean }>('fn', 'todo.manualPayment', {
      invoice: invoice ?? '', booking: booking ?? '', purpose: purpose ?? (askPurpose ? forWhat : ''), settles_payment: settlesPayment ?? '', refresh: refresh.join(','),
      method, received_on: on, reference: ref, amount, note, ...(file ? { proof: wire(file) } : {}) }));
    setRes(r);
    if (r.ok) { ctx.reload(); setFor('post_rental'); setOn(today); setRef(''); setAmount(''); setNote(''); setFile(null); }
  };
  const done = res?.ok ? (res.data.repeat ? 'That payment was already recorded.' : res.data.invoice_status === 'paid' || res.data.balance_cents === 0 ? (invoice ? 'Recorded. The invoice is paid and the owner gets a receipt.' : 'Recorded.') : `Recorded. ${cents2(res.data.balance_cents ?? 0)} is still owing.`) : null;
  return (
    <Card testID="manual-payment-form" label={`Record a payment for ${number}`}>
      {askPurpose ? <Pick label="What it pays" value={forWhat} options={PURPOSES} onChange={setFor} error={fe(res, 'purpose')} /> : null}
      <Pick label="Paid by" value={method} options={METHODS} onChange={setMethod} error={fe(res, 'method')} />
      <WhenField label="Date received" mode="date" value={on} onChange={setOn} error={fe(res, 'received_on')} />
      <Field label={method === 'cheque' ? 'Cheque number' : 'Reference'} value={ref} onChangeText={setRef} error={fe(res, 'reference')} help={REF_HINT[method]} />
      <Field label="Amount ($)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} error={fe(res, 'amount')} placeholder={balance > 0 ? (balance / 100).toFixed(2) : undefined}
        help={balance > 0 ? `Leave empty for the full ${invoice ? 'balance' : 'amount'}, ${cents2(balance)}. A smaller amount is a partial payment.` : 'The amount received.'} />
      <FilePick label="Proof (optional)" hint="A screenshot of the e-Transfer or a photo of the cheque." value={file} onChange={setFile} error={fe(res, 'proof')} name="proof" testID="manual-proof" />
      <Field label={method === 'other' ? 'How it was paid' : 'Note (optional)'} value={note} onChangeText={setNote} error={fe(res, 'note')} />
      <Problem res={res} />
      {done ? <View testID="manual-payment-done"><Notice tone="ok">{done}</Notice></View> : null}
      <Buttons>
        <Button label={pending ? 'Recording' : 'Record payment'} busy={pending} onPress={() => void submit()} />
        <Button label="Close" variant="ghost" onPress={() => setOpen(false)} />
      </Buttons>
    </Card>
  );
};

function VoidButton({ what, id, refresh, reload }: { what: 'payment' | 'signature'; id: string; refresh: string[]; reload: () => void }) {
  const { pending, run } = useCall();
  const [res, setRes] = useState<Res<null>>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <Button label="Void" variant="outline" onPress={() => setOpen(true)} testID={`void-${what}`} />;
  const submit = async () => {
    const r = await run((act) => act<null>('fn', what === 'payment' ? 'todo.manualPaymentVoid' : 'todo.paperSignatureVoid', { id, reason, refresh }));
    setRes(r);
    if (r.ok) { setOpen(false); reload(); }
  };
  return (
    <View style={{ width: '100%' }}>
      <Field label={`Why is this ${what} voided?`} value={reason} onChangeText={setReason} error={res && !res.ok ? (res.fieldErrors?.reason ?? res.message) : null}
        placeholder={what === 'payment' ? 'Why? For example: the cheque was returned' : 'Why? For example: wrong document'} />
      <Buttons>
        <Button label={pending ? 'Voiding' : `Void the ${what}`} variant="outline" busy={pending} onPress={() => void submit()} />
        <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
      </Buttons>
    </View>
  );
}

const DocLink = ({ label, href, ctx }: { label: string; href: string; ctx: ClientCtx }) => (
  <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={() => ctx.open(href)} style={{ minHeight: 48, justifyContent: 'center' }}>
    <Text style={[type.small, { color: color.red, textDecorationLine: 'underline' }]}>{label}</Text>
  </Pressable>
);
const Item = ({ voided, children }: { voided: boolean; children: ReactNode }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: color.track, opacity: voided ? 0.6 : 1 }}>{children}</View>);
const Line = ({ children }: { children: ReactNode }) => <Text style={[type.body, { flexShrink: 1, width: '100%' }]}>{children}</Text>;
const B = ({ children }: { children: ReactNode }) => <Text style={{ fontFamily: font.semi, color: color.ink }}>{children}</Text>;

interface ManualRow { id: string; method_label: string; amount_cents: number; received_on: string; reference: string | null; voided_at: string | null; void_reason?: string | null; note?: string | null; proof_document_id?: string | null; recorded_by_name?: string | null }
/** The payments recorded by hand on one invoice or booking, with Void (Admins). */
export const ManualPaymentList: ClientComp<{ rows: ManualRow[]; canVoid: boolean; docBase?: string; refresh?: string[] }> = ({ p, ctx }) => {
  const { rows, canVoid, docBase = '/admin/documents', refresh = [] } = p;
  if (!rows?.length) return null;
  return (
    <View testID="manual-payments">
      {newestFirst(rows, 'received_on').map((m) => (
        <Item key={m.id} voided={!!m.voided_at}>
          <Line><B>{cents2(m.amount_cents)}</B> by {m.method_label} on {day(m.received_on)}{m.reference ? `, ref. ${m.reference}` : ''}{m.recorded_by_name ? `. Recorded by ${m.recorded_by_name}` : ''}{m.note ? `. ${m.note}` : ''}</Line>
          {m.proof_document_id ? <DocLink label="Proof" href={`${docBase}/${m.proof_document_id}`} ctx={ctx} /> : null}
          {m.voided_at ? <Badge label={`Voided${m.void_reason ? `: ${m.void_reason}` : ''}`} tone="muted" /> : canVoid ? <VoidButton what="payment" id={m.id} refresh={refresh} reload={ctx.reload} /> : null}
        </Item>))}
    </View>
  );
};

interface PaperDoc { doc_type: string; target_id: string; label: string; signer?: string; witnesses?: 0 | 1 | 2 }
/** Record an official ServiceOntario form signed in ink: which form, who signed, the date, a note, and the scan. */
export const PaperSignatureForm: ClientComp<{ docs: PaperDoc[]; today: string; refresh?: string[]; label?: string; startOpen?: boolean; testId?: string }> = ({ p, ctx }) => {
  const { docs = [], today, refresh = [], label = 'Record an official form signed in ink', startOpen = false, testId = 'paper-signature' } = p;
  const { pending, run } = useCall();
  const [res, setRes] = useState<Res<{ id: string }>>(null);
  const [open, setOpen] = useState(startOpen);
  const [pick, setPickI] = useState(0);
  const [who, setWho] = useState(docs[0]?.signer ?? '');
  const [on, setOn] = useState(today);
  const [w1, setW1] = useState('');
  const [w2, setW2] = useState('');
  const [ex, setEx] = useState('');
  const [la, setLa] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<Picked | null>(null);
  if (!docs.length) return null;
  const doc = docs[pick] ?? docs[0]!;
  if (!open) return <Button label={label} variant="outline" onPress={() => setOpen(true)} testID={testId} />;
  const witnesses = doc.witnesses ?? 0;
  const submit = async () => {
    const r = await run((act) => act<{ id: string }>('fn', 'todo.paperSignature', {
      doc_type: doc.doc_type, target_id: doc.target_id, refresh: refresh.join(','), signer_name: who, signed_on: on, witness_1_name: w1, witness_2_name: w2,
      exemption_category: ex, legal_advice_choice: la, note, ...(file ? { scan: wire(file) } : {}) }));
    setRes(r);
    if (r.ok) { ctx.reload(); setWho(doc.signer ?? ''); setOn(today); setW1(''); setW2(''); setEx(''); setLa(''); setNote(''); setFile(null); }
  };
  return (
    <Card testID="paper-signature-form" label="Record a paper signature">
      {docs.length > 1
        ? <Pick label="Document" value={pick} options={docs.map((d, i) => [i, d.label] as const)} onChange={(i) => { setPickI(i); setWho(docs[i]?.signer ?? ''); }} error={fe(res, 'doc_type')} />
        : <Text style={[type.small, { fontFamily: font.semi, color: color.ink, marginBottom: space.sm }]}>{doc.label}</Text>}
      <Field label="Signed by" value={who} onChangeText={setWho} autoComplete="off" error={fe(res, 'signer_name')} />
      <WhenField label="Date signed" mode="date" value={on} onChange={setOn} error={fe(res, 'signed_on')} />
      {witnesses > 0 ? <Field label={witnesses === 2 ? 'First witness' : 'Witness'} value={w1} onChangeText={setW1} error={fe(res, 'witness_1_name')} /> : null}
      {witnesses === 2 ? <Field label="Second witness" value={w2} onChangeText={setW2} error={fe(res, 'witness_2_name')} /> : null}
      {witnesses === 0 ? <Field label="Witness (optional)" value={w1} onChangeText={setW1} /> : null}
      {doc.doc_type === 'investment_agreement' ? <>
        <Pick label="Exemption" value={ex} onChange={setEx} options={[['', 'As on the agreement'], ['accredited_investor', 'Accredited investor'], ['offering_memorandum_eligible', 'Offering memorandum, eligible investor']]} />
        <Pick label="Legal advice" value={la} onChange={setLa} options={[['', 'As on the agreement'], ['obtained', 'Obtained'], ['declined', 'Chose not to']]} />
      </> : null}
      <FilePick label="Scan of the signed document" hint="Every signed page, as one PDF, or a photo. Kept privately with the person's documents." value={file} onChange={setFile} error={fe(res, 'scan')} name="scan" testID="paper-scan" />
      <Field label="Note (optional)" value={note} onChangeText={setNote} />
      <Problem res={res} />
      {res?.ok ? <View testID="paper-signature-done"><Notice tone="ok">Recorded. It now counts as signed.</Notice></View> : null}
      <Buttons>
        <Button label={pending ? 'Recording' : 'Record signature'} busy={pending} onPress={() => void submit()} />
        <Button label="Close" variant="ghost" onPress={() => setOpen(false)} />
      </Buttons>
    </Card>
  );
};

interface PaperRow { id: string; title: string; vehicle_name: string | null; document_id: string | null; signer_name: string; signed_on: string; witness_1_name: string | null; witness_2_name: string | null; note: string | null; recorded_by_name: string | null; voided_at: string | null; void_reason: string | null }
export const PaperSignatureList: ClientComp<{ rows: PaperRow[]; canVoid: boolean; docBase?: string; refresh?: string[] }> = ({ p, ctx }) => {
  const { rows, canVoid, docBase = '/admin/documents', refresh = [] } = p;
  if (!rows?.length) return <Small>No paper signatures recorded.</Small>;
  return (
    <View testID="paper-signatures">
      {<CarList rows={newestFirst(rows, 'signed_on')}>{(r) => {
        const wit = [r.witness_1_name, r.witness_2_name].filter(Boolean);
        return (
          <Item key={r.id} voided={!!r.voided_at}>
            <Line><B>{r.title}</B>{r.vehicle_name ? `, ${r.vehicle_name}` : ''}: signed by {r.signer_name} on {day(r.signed_on)}{wit.length ? `, witnessed by ${wit.join(' and ')}` : ''}{r.recorded_by_name ? `. Recorded by ${r.recorded_by_name}` : ''}{r.note ? `. ${r.note}` : ''}</Line>
            {r.document_id ? <DocLink label="Scan" href={`${docBase}/${r.document_id}`} ctx={ctx} /> : null}
            {r.voided_at ? <Badge label={`Voided${r.void_reason ? `: ${r.void_reason}` : ''}`} tone="muted" /> : canVoid ? <VoidButton what="signature" id={r.id} refresh={refresh} reload={ctx.reload} /> : null}
          </Item>);
      }}</CarList>}
    </View>
  );
};
