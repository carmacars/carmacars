// Mirrors web/src/features/supply/PartnerPayoutForm.tsx (PartnerPayoutForm).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Field } from '@/ui/kit';
import { color, space } from '@/theme';
import type { ClientComp } from '../types';
import { Disclosure, Pick, useAct } from './lib';

// A partner's payout account, entered by an Admin (the account number encrypted, only the last four digits shown).
export const PartnerPayoutForm: ClientComp<{ partnerId: string; holder: string }> = ({ p, ctx }) => {
  const a = useAct<{ id: string }>();
  const [method, setMethod] = useState('bank_transfer');
  const [f, setF] = useState({ account_holder: p.holder, e_transfer_email: '', institution_no: '', transit_no: '', account_no: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = () => void a.fn('savePartnerPayout', { fields: { partner_id: p.partnerId, method, account_holder: f.account_holder, ...(method === 'e_transfer' ? { e_transfer_email: f.e_transfer_email } : { institution_no: f.institution_no, transit_no: f.transit_no, account_no: f.account_no }) } }, (r) => {
    setMsg(r.ok ? { ok: true, text: 'Saved. Verify it by phone before the next payout.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  });
  return (
    <Disclosure title="Add or change the payout account" testID="partner-payout-form">
      <Pick label="Paid by" value={method} onChange={setMethod} options={[['bank_transfer', 'Bank transfer'], ['e_transfer', 'e-Transfer']]} />
      <Field label="Account holder" value={f.account_holder} onChangeText={set('account_holder')} />
      {method === 'e_transfer'
        ? <Field label="e-Transfer email" value={f.e_transfer_email} onChangeText={set('e_transfer_email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
        : <>
          <Field label="Institution number (3 digits)" value={f.institution_no} onChangeText={set('institution_no')} keyboardType="number-pad" />
          <Field label="Transit number (5 digits)" value={f.transit_no} onChangeText={set('transit_no')} keyboardType="number-pad" />
          <Field label="Account number" value={f.account_no} onChangeText={set('account_no')} keyboardType="number-pad" autoComplete="off" />
        </>}
      {msg ? <Text accessibilityLiveRegion="polite" style={{ color: msg.ok ? color.ok : color.red }}>{msg.text}</Text> : null}
      <View><Button label={a.pending ? 'Saving' : 'Save the payout account'} busy={a.pending} onPress={save} /></View>
    </Disclosure>
  );
};
