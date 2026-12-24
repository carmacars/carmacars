// Mirrors web/src/features/field-portal/FinancePanels.tsx: field spending to approve, reimbursements owed, pay details of field staff.
import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Field, H2, P, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Pick, useCall } from './_ui';
import { money } from './web';
import { CarList } from '../common/car-filter';

interface SpendRow { id: string; staff: string; kind: string; spent_on: string; description: string; amount_cents: number; hst_cents: number; vehicle: string | null; booking: string | null;
  paid_with: 'own' | 'company'; status: string; note: string | null; receipt_url: string | null; service: boolean; charge_to?: 'company' | 'renter' | 'staff' | null; plate?: string | null; charge_booking?: string | null; charge_driver?: string | null }
interface PayIdRow { user_id: string; name: string; legal_name: string | null; email: string | null; phone: string | null; sin: string | null; cheque: boolean; complete: boolean; missing: string[] }
interface OwedPerson { staff_id: string; name: string; owed_cents: number | null; pending_cents: number; items: Array<{ id: string; spend_id: string | null; description: string; amount_cents: number; status: string }> }
const FOR: Record<string, string> = { company: 'Our own expense', renter: 'Billed to the rental', staff: 'Not on rental, driver' };
const STATUS: Record<string, string> = { submitted: 'Waiting', approved: 'Approved', refused: 'Declined', reimbursed: 'Paid back' };
const Err = ({ e }: { e: string | null }) => (e ? <Text accessibilityRole="alert" style={[type.small, { color: color.red, marginBottom: space.sm }]}>{e}</Text> : null);

function SpendActions({ r, reload }: { r: SpendRow; reload: () => void }) {
  const { busy, fn } = useCall();
  const [note, setNote] = useState('');
  const [forWhat, setForWhat] = useState<'' | 'company' | 'renter' | 'staff'>(r.charge_to ?? '');
  const [plate, setPlate] = useState(r.plate ?? '');
  const [booking, setBooking] = useState(r.charge_booking ?? '');
  const [driver, setDriver] = useState(r.charge_driver ?? '');
  const [err, setErr] = useState<string | null>(null);
  const go = async (action: 'claims.fieldSpendDecide' | 'claims.fieldSpendPaidBack', approve?: boolean) => {
    setErr(null);
    // r50: a decline always says why (the person is told)
    if (approve === false && note.trim().length < 3) { setErr('Say why it is declined: they see the reason.'); return; }
    // REQ-299 (5631): a reimbursement says who it is for: the renter's rental, the employee driving, or us
    if (approve === true && r.paid_with === 'own' && !forWhat) { setErr('Say who it is for: the renter\'s rental, the employee driving, or our own expense.'); return; }
    if (approve === true && forWhat === 'renter' && !booking.trim()) { setErr('Enter the booking number of the rental it is billed to.'); return; }
    if (approve === true && forWhat === 'staff' && !driver.trim()) { setErr('Enter the name of the employee who was driving.'); return; }
    const x = await fn(action, { p: { id: r.id, approve, note, ...(approve && forWhat ? { charge_to: forWhat } : {}), ...(approve && forWhat === 'renter' ? { booking } : {}), ...(approve && forWhat === 'staff' ? { driver } : {}), ...(approve && plate.trim() && plate !== (r.plate ?? '') ? { plate } : {}) } });
    if (!x.ok) { setErr(x.message); return; }
    reload();
  };
  return (
    <View>
      {r.status === 'submitted' ? <>
        {r.paid_with === 'own' ? <>
          <Pick label="Who it is for" value={forWhat} onChange={setForWhat} testID={`spend-for-${r.id}`}
            options={[['', 'Who is it for?'], ['renter', 'Billed to a renter\'s rental'], ['staff', 'Not on rental: employee driving'], ['company', 'Our own expense']]} />
          {forWhat === 'renter' ? <Field label="Booking number" value={booking} onChangeText={setBooking} placeholder="Booking number" testID={`spend-booking-${r.id}`} /> : null}
          {forWhat === 'staff' ? <Field label="Employee who was driving" value={driver} onChangeText={setDriver} placeholder="Employee driving" testID={`spend-driver-${r.id}`} /> : null}
          <Field label="Car plate" value={plate} onChangeText={setPlate} placeholder="Car plate" testID={`spend-plate-${r.id}`} />
        </> : null}
        <Button label="Approve" disabled={busy} onPress={() => void go('claims.fieldSpendDecide', true)} testID={`spend-approve-${r.id}`} />
        <Field label="Why declined" value={note} onChangeText={setNote} placeholder="Why declined" testID={`spend-reason-${r.id}`} />
        <Button variant="outline" label="Decline" disabled={busy} onPress={() => void go('claims.fieldSpendDecide', false)} testID={`spend-decline-${r.id}`} /></> : null}
      {r.status === 'approved' && r.paid_with === 'own' ? <Button label="Mark paid back" disabled={busy} onPress={() => void go('claims.fieldSpendPaidBack')} testID={`spend-paid-${r.id}`} /> : null}
      <Err e={err} />
    </View>
  );
}

export const SpendingPanel: ClientComp<{ rows: SpendRow[] }> = ({ p, ctx }) => (
  <Appear><View testID="field-spending">
    <H2>Field spending to approve or pay back</H2>
    {p.rows.length === 0 ? <Small>Nothing waiting.</Small> : <CarList rows={newestFirst(p.rows, 'spent_on')}>{(r) => (
      <Card key={r.id} style={{ marginBottom: space.md }}>
        <Text style={type.body}>{r.staff}</Text><Small>{r.spent_on}</Small>
        <P>{r.description}</P>
        {r.vehicle ? <Small>{r.vehicle}{r.booking ? `, ${r.booking}` : ''}</Small> : null}
        {r.service ? <Small>Service: already on the car</Small> : null}
        <Text style={[type.body, { marginTop: space.sm }]}>{money(r.amount_cents + r.hst_cents, { cents: true })}</Text>
        <Small>{r.paid_with === 'own' ? 'Their own money: pay back' : 'Company card/cash'}</Small>
        {r.charge_to ? <View testID={`spend-tag-${r.id}`}><Small>{FOR[r.charge_to]}{r.charge_to === 'renter' && r.charge_booking ? ` ${r.charge_booking}` : ''}{r.charge_to === 'staff' && r.charge_driver ? `: ${r.charge_driver}` : ''}{r.plate ? `, ${r.plate}` : ''}</Small></View> : null}
        {r.receipt_url ? <Button variant="outline" label="Open" onPress={() => void Linking.openURL(r.receipt_url!)} /> : <Small>Missing</Small>}
        <Small>{STATUS[r.status] ?? r.status}</Small>{r.note ? <Small>{r.note}</Small> : null}
        <SpendActions r={r} reload={ctx.reload} />
      </Card>)}</CarList>}
  </View></Appear>
);

function PaidBack({ id, label, reload }: { id: string; label: string; reload: () => void }) {
  const { busy, fn } = useCall();
  const [err, setErr] = useState<string | null>(null);
  return (<View>
    <Button variant="outline" label={busy ? 'Saving' : label} disabled={busy} testID={`reimb-paid-${id}`} onPress={async () => {
      setErr(null);
      const x = await fn('claims.reimbursementPaid', { p: { id } });
      if (!x.ok) { setErr(x.message); return; }
      reload();
    }} /><Err e={err} /></View>);
}
export const ReimbursementsPanel: ClientComp<{ owedCents: number; people: OwedPerson[] }> = ({ p, ctx }) => (
  <Appear><View testID="reimbursements">
    <H2>Reimbursements owed: {money(p.owedCents, { cents: true })}</H2>
    <Small style={{ marginBottom: space.sm }}>Staff who paid with their own money. Approved items are owed and paid back with their pay; waiting items are still with Finance.</Small>
    {p.people.length === 0 ? <Small>Nothing owed.</Small> : p.people.map((x) => (
      <Card key={x.staff_id} testID={`reimb-${x.staff_id}`} style={{ marginBottom: space.md }}>
        <Text style={type.body}><Text style={{ fontWeight: '700' }}>{x.name}</Text>: {money(x.owed_cents ?? 0, { cents: true })} owed{x.pending_cents ? `, ${money(x.pending_cents, { cents: true })} waiting for approval` : ''}</Text>
        {x.items.map((i) => (
          <View key={i.id} style={{ marginTop: space.sm }}>
            <Text style={type.body}>{i.description} <Text style={type.small}>{money(i.amount_cents, { cents: true })}, {i.status === 'owed' ? 'approved' : 'waiting'}</Text></Text>
            {i.status === 'owed' ? <PaidBack id={i.id} label="Mark paid back" reload={ctx.reload} /> : null}
          </View>))}
      </Card>))}
  </View></Appear>
);

function Reveal({ r, what }: { r: PayIdRow; what: 'sin' | 'cheque' }) {
  const { busy, fn } = useCall();
  const [v, setV] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('Payroll');
  // the website asks with window.prompt; the phone asks in place
  const go = async () => {
    if (!reason.trim()) return;
    const x = await fn<{ value: string }>('claims.payIdentityReveal', { user: r.user_id, what, reason });
    if (!x.ok) { setErr(x.message); return; }
    setAsking(false);
    if (what === 'cheque') void Linking.openURL(x.data.value); else setV(x.data.value);
  };
  return (<View>
    <Text style={type.body}>{v ?? (what === 'sin' ? r.sin : '')}</Text>
    <Button variant="outline" label={what === 'sin' ? (v ? 'Shown' : 'Show') : 'Open'} disabled={busy} onPress={() => setAsking(true)} />
    {asking ? <View>
      <Field label={`Why do you need ${what === 'sin' ? 'the SIN' : 'the void cheque'}? It is recorded.`} value={reason} onChangeText={setReason} />
      <Button label="OK" disabled={busy || !reason.trim()} onPress={() => void go()} />
      <Button variant="ghost" label="Cancel" onPress={() => setAsking(false)} /></View> : null}
    <Err e={err} /></View>);
}

export const PayIdentityPanel: ClientComp<{ rows: PayIdRow[] }> = ({ p }) => {
  const missing = p.rows.filter((r) => !r.complete);
  return (
    <Appear><View testID="pay-identity-list">
      <H2>Pay details of field staff</H2>
      <P>{missing.length ? `${missing.length} missing their pay details. Each has a To do.` : 'Everyone has entered their pay details.'} Showing a SIN or a cheque is recorded with your reason.</P>
      {p.rows.map((r) => (
        <Card key={r.user_id} style={{ marginBottom: space.md }}>
          <Text style={type.body}>{r.name}</Text>
          {r.legal_name ? <Small>{r.legal_name}</Small> : null}
          {r.sin ? <View><Small>SIN</Small><Reveal r={r} what="sin" /></View> : null}
          {r.cheque ? <View><Small>Void cheque</Small><Reveal r={r} what="cheque" /></View> : null}
          <Small>{r.missing.length ? `Missing: ${r.missing.join(', ')}` : 'Complete'}</Small>
        </Card>))}
    </View></Appear>
  );
};
