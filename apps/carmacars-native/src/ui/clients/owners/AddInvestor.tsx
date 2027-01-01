// Mirrors web/src/features/admin/AddInvestor.tsx (AddInvestor).
import { useState } from 'react';
import { Text } from 'react-native';
import { Appear, Button, Check, Field, H3, Row, Small } from '@/ui/kit';
import { color } from '@/theme';
import type { ClientComp } from '../types';
import { Info } from '../fleet/parts';
import { AddressInput } from './AddressInput';
import { infoText } from './_web';
import { Pick, Sheet, useAct } from './lib';

// Admin > Investors, Add an investor: the record, and with Invite now (on by default) the invitation in one step.
export const AddInvestor: ClientComp<{ defaultBps: number }> = ({ p, ctx }) => {
  const a = useAct<{ id: string; email: string }>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ legal_name: '', investor_type: 'individual', signatory_name: '', email: '', phone: '', address: '', committed: '', roi: String(p.defaultBps / 100), invite: true });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    setMsg(null);
    const committed = f.committed.trim() ? Math.round(Number(f.committed.replace(/[$,\s]/g, '')) * 100) : null;
    const bps = Math.round(Number(f.roi) * 100);
    if (committed !== null && !(committed > 0)) { setMsg({ ok: false, text: 'The amount committed is a number of dollars.' }); return; }
    if (!(bps >= 1 && bps <= 10000)) { setMsg({ ok: false, text: 'The yearly return is a percentage between 0.01 and 100.' }); return; }
    setBusy(true);
    try {
      const r = await a.run('admin', 'investor_create', { legal_name: f.legal_name, investor_type: f.investor_type, signatory_name: f.investor_type === 'corporation' ? f.signatory_name : null,
        email: f.email, phone: f.phone, address: f.address, committed_amount_cents: committed, offered_yearly_bps: bps });
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      if (f.invite) {
        const name = f.investor_type === 'corporation' ? f.signatory_name || f.legal_name : f.legal_name;
        const inv = await a.run('fn', 'owners.inviteAccount', { i: { role: 'investor', email: r.data.email, full_name: name, investor_id: r.data.id } }) as unknown as { ok: boolean; message: string; data: { existed: boolean; email: string } };
        setMsg(inv.ok ? { ok: true, text: inv.data.existed ? 'Added. They already sign in: linked, no email sent.' : `Added and invited: the invitation went to ${inv.data.email}.` } : { ok: false, text: `Added, but the invitation failed: ${inv.message}` });
      } else setMsg({ ok: true, text: 'Added. Invite them from the list when ready.' });
      setF((x) => ({ ...x, legal_name: '', signatory_name: '', email: '', phone: '', address: '', committed: '' }));
      ctx.reload();
    } finally { setBusy(false); }
  };
  if (!open) return <><Button label="Add an investor" onPress={() => setOpen(true)} testID="add-investor" />{msg ? <Small>{msg.text}</Small> : null}</>;
  return (
    <Appear><Sheet testID="add-investor-form">
      <H3>Add an investor</H3>
      <Field label="Legal name" value={f.legal_name} onChangeText={set('legal_name')} testID="ai-name" />
      <Pick label="Type" value={f.investor_type} onChange={set('investor_type')} options={[['individual', 'Individual'], ['corporation', 'Corporation']]} testID="ai-type" />
      {f.investor_type === 'corporation' ? <Field label="Person who signs for the corporation" value={f.signatory_name} onChangeText={set('signatory_name')} testID="ai-sign" /> : null}
      <Field label="Email" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} testID="ai-email" />
      <Field label="Phone" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" testID="ai-phone" />
      <AddressInput label="Address" value={f.address} onChange={set('address')} placeholder="Start typing the street address" testID="ai-address" anywhere />
      <Field label="Amount committed ($, optional)" value={f.committed} onChangeText={set('committed')} keyboardType="decimal-pad" testID="ai-committed" />
      <Field label="Yearly return offered (%)" value={f.roi} onChangeText={set('roi')} keyboardType="decimal-pad" testID="ai-roi" />
      <Info text={infoText('investor_roi') ?? ''} label="About the yearly return offered" />
      <Check sw label="Invite now: email them a link to set a password for the investor portal" on={f.invite} onChange={(v) => setF((x) => ({ ...x, invite: v }))} testID="ai-invite" />
      {msg ? <Text accessibilityLiveRegion="polite" testID="ai-msg" style={{ color: msg.ok ? color.body : color.red }}>{msg.text}</Text> : null}
      <Row><Button label={busy ? 'Adding' : f.invite ? 'Add and invite' : 'Add the investor'} busy={busy} onPress={() => void submit()} testID="ai-submit" /><Button variant="ghost" label="Close" onPress={() => setOpen(false)} /></Row>
    </Sheet></Appear>
  );
};
