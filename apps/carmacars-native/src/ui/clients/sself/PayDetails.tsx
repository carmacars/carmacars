import { useState } from 'react';
import { Text, View } from 'react-native';
import type { ClientComp } from '../types';
import { color, space, type } from '@/theme';
import { Button, Card, Chip, Field, Small, Wrap } from '@/ui/kit';
import { small, useFn } from './parts';

// features/staff/PayDetails: Profile > Pay details (release 33, migration 0730). The account number is never shown again
// after it is saved: only its last 4 digits. The methods and their words are features/staff/pay-details.ts, copied.
const PAY_METHODS = ['bank_transfer', 'e_transfer', 'paypal', 'wise', 'gcash', 'onlinejobs'] as const;
type PayMethod = (typeof PAY_METHODS)[number];
const PAY_METHOD_LABEL: Record<PayMethod, string> = {
  bank_transfer: 'Bank account', e_transfer: 'Interac e-Transfer (Canada)', paypal: 'PayPal', wise: 'Wise', gcash: 'GCash', onlinejobs: 'Through OnlineJobs.ph'
};
const CANADA_PAY_METHODS: PayMethod[] = ['bank_transfer', 'e_transfer'];
const payMethodsFor = (canada: boolean, current?: PayMethod | null): PayMethod[] =>
  canada ? PAY_METHODS.filter((m) => CANADA_PAY_METHODS.includes(m) || m === current) : [...PAY_METHODS];
type Input = { method: PayMethod; account_holder: string; country?: string; bank_name?: string; institution_no?: string; transit_no?: string; account_no?: string; email?: string };
type Current = { id: string; method: PayMethod; shown: string; account_holder: string; verified: boolean; at: string };
type View_ = { current: Current | null; methods: PayMethod[] };

export const PayDetails: ClientComp<{ portal: 'va' | 'field'; view: View_ | null; canada?: boolean }> = ({ p }) => {
  const fn = useFn();
  const canada = p.canada ?? p.portal === 'field';
  const [cur, setCur] = useState<Current | null>(p.view?.current ?? null);
  const [open, setOpen] = useState(!p.view?.current);
  const [f, setF] = useState<Input>({ method: 'bank_transfer', account_holder: '' });
  const [fe, setFe] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Input, v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true); setErr(null); setFe({});
    const r = await fn<View_>('payDetails', { portal: p.portal, input: f }).catch(() => null);
    setBusy(false);
    if (!r) { setErr('Something went wrong. Try again.'); return; }
    if (!r.ok) { setErr(r.message); setFe(r.fieldErrors ?? {}); return; }
    setCur(r.data.current); setOpen(false); setF({ method: f.method, account_holder: '' });
  };
  const input = (k: keyof Input, label: string, o: { keyboard?: 'number-pad' | 'phone-pad' | 'email-address'; auto?: 'name' | 'email' | 'country' | 'off' } = {}) => (
    <Field key={k} label={label} value={(f[k] as string) ?? ''} onChangeText={(v) => set(k, v)} error={fe[k]} keyboardType={o.keyboard}
      autoComplete={o.auto === 'country' ? 'country' : o.auto} autoCapitalize={o.keyboard === 'email-address' ? 'none' : undefined} testID={`pay-${k}`} />
  );
  return (
    <Card testID="pay-details">
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Pay details</Text>
      {cur ? <Text style={[type.small, { marginBottom: space.sm }]} testID="pay-current">{cur.shown}, in the name of {cur.account_holder}. {cur.verified ? 'Verified.' : 'An Admin will confirm them with you.'}</Text>
        : <Text style={[type.small, { marginBottom: space.sm }]}>How you want to be paid. Only the last 4 digits of an account number are ever shown again.</Text>}
      {canada ? <Small style={{ marginBottom: space.sm }}>Pay to a Canadian bank account goes out by itself once it is approved each week. Other ways are paid by hand and can take longer.</Small> : null}
      {!open ? <Button label="Change my pay details" variant="outline" onPress={() => setOpen(true)} style={small} testID="pay-change" /> : (
        <View accessibilityLabel="Pay details">
          <Text style={[type.label, { marginBottom: space.xs }]}>How you are paid</Text>
          <Wrap style={{ marginBottom: space.md }}>
            {payMethodsFor(canada, cur?.method).map((m) => <Chip key={m} label={m === 'bank_transfer' && canada ? 'Direct deposit (Canadian bank account)' : PAY_METHOD_LABEL[m]} on={f.method === m} onPress={() => set('method', m)} testID={`pay-method-${m}`} />)}
          </Wrap>
          {input('account_holder', 'Account holder (your name as the bank has it)', { auto: 'name' })}
          {f.method === 'bank_transfer' ? <>
            {input('bank_name', 'Bank')}
            {input('country', 'Country of the bank (optional)', { auto: 'country' })}
            {input('account_no', 'Account number', { keyboard: 'number-pad', auto: 'off' })}
            {p.portal === 'field' ? input('institution_no', 'Institution number (3 digits, optional)', { keyboard: 'number-pad' }) : null}
            {p.portal === 'field' ? input('transit_no', 'Transit number (5 digits, optional)', { keyboard: 'number-pad' }) : null}
          </> : null}
          {f.method === 'gcash' ? input('account_no', 'GCash mobile number', { keyboard: 'phone-pad', auto: 'off' }) : null}
          {f.method === 'e_transfer' || f.method === 'paypal' || f.method === 'wise' ? input('email', 'Email address for the payment', { keyboard: 'email-address', auto: 'email' }) : null}
          <Wrap>
            <Button label={busy ? 'Saving' : 'Save my pay details'} busy={busy} onPress={() => void save()} style={small} testID="pay-save" />
            {cur ? <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} style={small} /> : null}
          </Wrap>
          {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red, marginTop: space.sm }]}>{err}</Text> : null}
        </View>)}
    </Card>
  );
};
