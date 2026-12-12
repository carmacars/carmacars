import { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Button, Check, Field, Notice, P, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { Buttons, Fold, Kicker, Pick, Radio, Sheet, today, useCall, type Prompt, type Terms } from './parts';

// Two prompts of Admin > Today about owners (migration 0078; web features/admin/OwnerMoneyPrompts.tsx): the first and last
// month an owner really paid after their invoices were voided, and the terms agreed with an owner whose cars still run on
// the standard grid. Each also has its "Not needed" / "These are correct".
const dollars = (c: number | string | null | undefined) => (c === null || c === undefined || c === '' ? '' : (Number(c) / 100).toFixed(2));
const cents = (s: string) => { const t = s.replace(/[$,\s]/g, ''); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
const METHODS: Array<[string, string]> = [['e_transfer', 'e-Transfer'], ['cash', 'Cash'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer'], ['other', 'Other']];

function Dismiss({ k, label, testId, reload }: { k: string; label: string; testId: string; reload: () => void }) {
  const { pending, run } = useCall();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <Button label={pending ? 'Working' : label} variant="outline" busy={pending} testID={testId}
        onPress={() => void run((act) => act('fn', 'todo.guided', { action: 'todo_dismiss', p: { key: k } })).then((r) => { if (r.ok) reload(); else setMsg(r.message); })} />
      {msg ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{msg}</Text> : null}
    </>
  );
}

const ErrBox = ({ msg }: { msg: string | null }) => (msg ? <Notice tone="bad">{msg}</Notice> : null);

export const FirstLastPaid: ClientComp<{ p: Prompt }> = ({ p: { p }, ctx }) => {
  const cars = p.cars ?? [];
  const drafts = p.drafts ?? [];
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'car' | 'total'>('car');
  const [amt, setAmt] = useState<Record<string, string>>({});
  const [total, setTotal] = useState('');
  const [ticked, setTicked] = useState<string[]>(() => cars.map((c) => c.vehicle_id));
  const [method, setMethod] = useState('e_transfer');
  const [on, setOn] = useState(today);
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [receipt, setReceipt] = useState(false);
  const [keep, setKeep] = useState<Record<string, 'keep' | 'void'>>(() => Object.fromEntries(drafts.map((x) => [x.invoice_id, 'keep'])));
  const [msg, setMsg] = useState<string | null>(null);
  const { pending, run } = useCall();
  const tid = `todo-act-${p.key}`;
  const submit = async () => {
    const body: Record<string, unknown> = { owner_id: p.owner_id, method, received_on: on, reference: ref || null, note: note || null, receipt,
      drafts: Object.entries(keep).map(([invoice_id, action]) => ({ invoice_id, action })) };
    if (mode === 'total') {
      const t = cents(total);
      if (!t || Number.isNaN(t)) { setMsg('Enter the total paid.'); return; }
      body.total_cents = t; body.vehicle_ids = ticked;
    } else {
      const rows = cars.map((c) => ({ vehicle_id: c.vehicle_id, amount_cents: cents(amt[c.vehicle_id] ?? '') }));
      if (rows.some((r) => Number.isNaN(r.amount_cents))) { setMsg('Enter each amount in dollars, like 678 or 678.50.'); return; }
      body.cars = rows;
    }
    const r = await run((act) => act('fn', 'todo.guided', { action: 'first_last_paid_record', p: body }));
    if (!r.ok) { setMsg(r.message); return; }
    setOpen(false); ctx.reload();
  };
  return (
    <View>
      <Buttons>
        <Button label="Record what they paid" hint="Opens a pop-up" onPress={() => { setMsg(null); setOpen(true); }} testID={tid} />
        <Dismiss k={p.key} label="Not needed" testId={`${tid}-dismiss`} reload={ctx.reload} />
      </Buttons>
      <Sheet open={open} onClose={() => setOpen(false)} title={`First and last month paid by ${p.owner ?? ''}`} testID={`${tid}-dialog`}>
        <P style={type.small}>Type what they really paid, tax included. Each car gets its first and last month invoice marked paid (no invoice email; the owner gets a receipt only if you tick it below), and the two prepaid months count on their monthly invoices.</P>
        <Kicker>Amount</Kicker>
        <Radio label="Per car" on={mode === 'car'} onPress={() => setMode('car')} />
        <Radio label="One total for several cars (split evenly)" on={mode === 'total'} onPress={() => setMode('total')} testID={`${tid}-total-mode`} />
        <View style={{ height: space.md }} />
        {mode === 'car' ? cars.map((c) => (
          <Field key={c.vehicle_id} label={`${c.name} ($)`} keyboardType="decimal-pad" value={amt[c.vehicle_id] ?? ''} onChangeText={(v) => setAmt((s) => ({ ...s, [c.vehicle_id]: v }))}
            help={`${c.voided_cents ? `The voided invoice was $${dollars(c.voided_cents)}. ` : ''}Empty: nothing for this car.`} />
        )) : (
          <View>
            <Field label="Total paid ($)" keyboardType="decimal-pad" value={total} onChangeText={setTotal} testID={`${tid}-total`} />
            <Kicker>For these cars</Kicker>
            {cars.map((c) => <Check key={c.vehicle_id} label={c.name} on={ticked.includes(c.vehicle_id)} onChange={(v) => setTicked((s) => (v ? [...s, c.vehicle_id] : s.filter((x) => x !== c.vehicle_id)))} />)}
          </View>
        )}
        <Pick label="Paid by" value={method} options={METHODS} onChange={setMethod} />
        <WhenField label="Date received" mode="date" value={on} onChange={setOn} />
        <Field label={method === 'cheque' ? 'Cheque number' : 'Reference'} value={ref} onChangeText={setRef} />
        <Field label="Note (optional)" value={note} onChangeText={setNote} />
        {drafts.map((x) => (
          <View key={x.invoice_id} testID={`${tid}-draft`}>
            <Kicker>Draft {x.invoice_number} (${dollars(x.total_cents)})</Kicker>
            <Radio label="Keep it (send or change it later)" on={keep[x.invoice_id] === 'keep'} onPress={() => setKeep((s) => ({ ...s, [x.invoice_id]: 'keep' }))} />
            <Radio label="Void it (replaced by what they paid)" on={keep[x.invoice_id] === 'void'} onPress={() => setKeep((s) => ({ ...s, [x.invoice_id]: 'void' }))} testID={`${tid}-draft-void`} />
          </View>))}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, marginVertical: space.sm }}>
          <Switch value={receipt} onValueChange={setReceipt} accessibilityLabel="Email the owner a receipt" testID={`${tid}-receipt`} trackColor={{ true: color.red, false: color.line }} />
          <Text style={[type.body, { flex: 1 }]}>Email the owner a receipt</Text>
        </View>
        <ErrBox msg={msg} />
        <Buttons>
          <Button label={pending ? 'Recording' : 'Record as paid'} busy={pending} onPress={() => void submit()} testID={`${tid}-submit`} />
          <Button label="Cancel" variant="outline" onPress={() => setOpen(false)} />
        </Buttons>
      </Sheet>
    </View>
  );
};

type TermFields = { share: string; ins: string; trk: string; inst: string; fl: string };
const fromTerms = (t?: Terms): TermFields => ({ share: t?.revenue_share_bps !== null && t?.revenue_share_bps !== undefined && t.revenue_share_bps !== '' ? String(Number(t.revenue_share_bps) / 100) : '',
  ins: dollars(t?.insurance_fee_cents), trk: dollars(t?.tracker_fee_cents), inst: dollars(t?.install_fee_cents), fl: dollars(t?.first_last_cents) });
const EMPTY: TermFields = { share: '', ins: '', trk: '', inst: '', fl: '' };
function toTerms(f: TermFields): Record<string, number | null> | string {
  const out: Record<string, number | null> = {};
  if (f.share.trim()) { const n = Number(f.share.replace('%', '')); if (!Number.isFinite(n) || n < 0 || n > 100) return 'The Management fee (Revenue Share) is a percentage from 0 to 100.'; out.revenue_share_bps = Math.round(n * 100); }
  for (const [k, v] of [['insurance_fee_cents', f.ins], ['tracker_fee_cents', f.trk], ['install_fee_cents', f.inst], ['first_last_cents', f.fl]] as const) {
    const c = cents(v); if (c !== null) { if (Number.isNaN(c) || c < 0) return 'Enter each fee in dollars, like 339 or 339.50.'; out[k] = c; }
  }
  return out;
}
function TermInputs({ f, set, req }: { f: TermFields; set: (f: TermFields) => void; req?: boolean }) {
  const row = (k: keyof TermFields, label: string, hint?: string) => (
    <Field label={label} keyboardType="decimal-pad" value={f[k]} onChangeText={(v) => set({ ...f, [k]: v })} help={hint} />);
  return (
    <View>
      {row('share', 'Management fee (Revenue Share) (%)')}
      {row('ins', 'Insurance Fee, a month ($)')}
      {row('trk', 'Tracker Fee, a month ($)')}
      {row('inst', 'Install Fee ($)')}
      {row('fl', 'First and last month ($)', req ? 'Empty: two months of the Insurance Fee.' : undefined)}
    </View>
  );
}

export const TermsAgreed: ClientComp<{ p: Prompt }> = ({ p: { p }, ctx }) => {
  const cars = p.cars ?? [];
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<TermFields>(() => fromTerms(p.grid));
  const [own, setOwn] = useState<Record<string, TermFields>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const { pending, run } = useCall();
  const tid = `todo-act-${p.key}`;
  const submit = async () => {
    const t = toTerms(f); if (typeof t === 'string') { setMsg(t); return; }
    const carRows: Array<{ vehicle_id: string; terms?: Record<string, number | null> }> = [];
    for (const c of cars) {
      const o = own[c.vehicle_id];
      if (o) { const ct = toTerms(o); if (typeof ct === 'string') { setMsg(`${c.name}: ${ct}`); return; } carRows.push({ vehicle_id: c.vehicle_id, terms: ct }); }
      else carRows.push({ vehicle_id: c.vehicle_id });
    }
    const r = await run((act) => act('fn', 'todo.guided', { action: 'terms_agreed_save', p: { owner_id: p.owner_id, terms: t, cars: carRows } }));
    if (!r.ok) { setMsg(r.message); return; }
    setOpen(false); ctx.reload();
  };
  return (
    <View>
      <Buttons>
        <Button label="Enter the terms" hint="Opens a pop-up" onPress={() => { setMsg(null); setOpen(true); }} testID={tid} />
        <Dismiss k={p.key} label="These are correct" testId={`${tid}-dismiss`} reload={ctx.reload} />
      </Buttons>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Terms agreed with ${p.owner ?? ''}`} testID={`${tid}-dialog`}>
        <P style={type.small}>Filled in from the standard grid. Type what you agreed, to the cent. These become the owner&apos;s terms and every car&apos;s, unless a car has its own below.</P>
        <TermInputs f={f} set={setF} req />
        {cars.map((c) => (
          <Fold key={c.vehicle_id} open={!!own[c.vehicle_id]}
            summary={`${own[c.vehicle_id] ? 'Same as above for' : 'Different terms for'} ${c.name}${c.signed ? ' (schedule signed: an updated schedule goes to the owner to sign)' : ''}`}
            onToggle={() => setOwn((s) => { const n = { ...s }; if (n[c.vehicle_id]) delete n[c.vehicle_id]; else n[c.vehicle_id] = { ...EMPTY }; return n; })}>
            {own[c.vehicle_id] ? <><Small style={{ marginBottom: space.sm }}>Empty fields: the owner&apos;s terms above.</Small>
              <TermInputs f={own[c.vehicle_id]!} set={(x) => setOwn((s) => ({ ...s, [c.vehicle_id]: x }))} /></> : null}
          </Fold>))}
        <ErrBox msg={msg} />
        <Buttons>
          <Button label={pending ? 'Saving' : 'Save the terms'} busy={pending} onPress={() => void submit()} testID={`${tid}-submit`} />
          <Button label="Cancel" variant="outline" onPress={() => setOpen(false)} />
        </Buttons>
      </Sheet>
    </View>
  );
};
