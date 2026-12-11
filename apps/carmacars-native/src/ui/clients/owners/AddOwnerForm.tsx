// Mirrors web/src/features/owner-billing/AddOwnerForm.tsx (AddOwnerForm).
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Check, Field, Notice, Small } from '@/ui/kit';
import { space } from '@/theme';
import type { ClientComp } from '../types';
import { Pick, useAct } from './lib';

// Owners > Add an owner: on file without a car, with the owner's default terms if agreed. Nothing is emailed unless
// "Invite the owner now" is ticked. A corporation can be added on the fleet supplier route (no fee terms).
const cents = (s: string) => (s.trim() === '' ? null : Math.round(Number(s.replace(/[$,\s]/g, '')) * 100));
const bps = (s: string) => (s.trim() === '' ? null : Math.round(Number(s.replace(/[%\s]/g, '')) * 100));

export const AddOwnerForm: ClientComp = ({ ctx }) => {
  const a = useAct<{ owner_id: string; invited: boolean; note: string | null }>();
  const [f, setF] = useState({ legal_name: '', email: '', phone: '', owner_type: 'individual', corporation_name: '', ins: '', trk: '', share: '', route: '' });
  const fleet = f.owner_type === 'corporation' && f.route === 'fleet_supplier';
  const [invite, setInvite] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const submit = () => {
    setMsg(null);
    void a.fn('addOwner', { i: { legal_name: f.legal_name, email: f.email.trim() || undefined, phone: f.phone.trim() || undefined, owner_type: f.owner_type, corporation_name: f.corporation_name || undefined,
      ...(fleet ? { route: 'fleet_supplier' } : { terms: { insurance_fee_cents: cents(f.ins), tracker_fee_cents: cents(f.trk), revenue_share_bps: bps(f.share) } }), invite } }, (r) => {
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      setMsg({ ok: true, text: r.data.note ?? 'Added. Nothing was emailed: invite the owner when ready.' });
      ctx.open(`/admin/owners/${r.data.owner_id}`);
    });
  };
  return (
    <View testID="addowner-form" style={{ gap: space.sm }}>
      <Field label="Full legal name" value={f.legal_name} onChangeText={set('legal_name')} error={a.err('legal_name')} testID="addowner-legal_name" />
      <Field label="Email" value={f.email} onChangeText={set('email')} error={a.err('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} testID="addowner-email" />
      <Field label="Phone (optional when there is an email)" value={f.phone} onChangeText={set('phone')} error={a.err('phone')} keyboardType="phone-pad" testID="addowner-phone" />
      <Pick label="The owner is" value={f.owner_type} onChange={set('owner_type')} options={[['individual', 'An individual'], ['corporation', 'A corporation']]} testID="addowner-owner_type" />
      {f.owner_type === 'corporation' ? <Field label="Corporation name" value={f.corporation_name} onChangeText={set('corporation_name')} error={a.err('corporation_name')} testID="addowner-corporation_name" /> : null}
      {f.owner_type === 'corporation' ? <Pick label="Route" value={f.route} onChange={set('route')} options={[['', 'Enrol the cars (the standard terms)'], ['fleet_supplier', 'Fleet supplier: leases the cars to CarmaCars']]} testID="addowner-route"
        help={fleet ? "The default lease terms and Upkeep Table are set at once (Program settings; change them on the owner's Terms tab). No fees; he signs in the owner portal only." : undefined} /> : null}
      {!fleet ? <View style={{ gap: space.xs }}>
        <Small>Terms agreed (optional, an Admin)</Small>
        <Field label="Insurance Fee ($ per month)" value={f.ins} onChangeText={set('ins')} error={a.err('ins')} keyboardType="decimal-pad" testID="addowner-ins" />
        <Field label="Tracker Fee ($ per month)" value={f.trk} onChangeText={set('trk')} error={a.err('trk')} keyboardType="decimal-pad" testID="addowner-trk" />
        <Field label="Revenue Share to the owner (%)" value={f.share} onChangeText={set('share')} error={a.err('share')} keyboardType="decimal-pad" testID="addowner-share" help="Empty: the standard terms. They become the default for the owner's cars." />
      </View> : null}
      <Check label="Invite the owner now (they get an email to choose a password). Unticked: nothing is sent." on={invite} onChange={setInvite} testID="addowner-invite" />
      <Button label={a.pending ? 'Saving' : 'Add the owner'} busy={a.pending} onPress={submit} testID="addowner-save" />
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
    </View>
  );
};
