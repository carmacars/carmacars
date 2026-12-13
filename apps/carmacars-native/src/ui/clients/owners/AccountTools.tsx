// Mirrors web/src/features/admin/AccountTools.tsx (InviteForm, InviteRecordButton, PasswordLinkButton).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Check, Field, Row, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { color, space } from '@/theme';
import type { ClientComp } from '../types';
import { ask, Pick, useAct } from './lib';
import { SendGenerated } from './SignRequests';

const Msg = ({ m }: { m: { ok: boolean; text: string } | null }) => (m ? <Text accessibilityLiveRegion="polite" style={{ color: m.ok ? color.body : color.red, fontSize: 14 }}>{m.text}</Text> : null);

export const PasswordLinkButton: ClientComp<{ userId: string; label?: string; testId?: string }> = ({ p }) => {
  const a = useAct<{ email: string }>();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const go = async () => {
    if (!(await ask('Email this person a link to choose a password? It works for 24 hours.', '', 'Send'))) return;
    await a.fn('sendPasswordLink', { userId: p.userId }, (r) => setMsg(r.ok ? { ok: true, text: `Sent to ${r.data.email}.` } : { ok: false, text: r.message }));
  };
  return <View style={{ gap: space.xs }}><Button variant="outline" label={a.pending ? 'Sending' : p.label ?? 'Send password link'} busy={a.pending} onPress={() => void go()} testID={p.testId} /><Msg m={msg} /></View>;
};

/** One click: a sign-in for an owner or investor on file, with the invitation email to their address. */
export const InviteRecordButton: ClientComp<{ role: 'owner' | 'investor'; recordId: string; email: string | null; name: string; testId?: string }> = ({ p, ctx }) => {
  const a = useAct<{ existed: boolean; email: string }>();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!p.email) return <Small>Add an email to invite</Small>;
  const go = async () => {
    if (!(await ask(`Invite ${p.name} (${p.email}) to the ${p.role} portal? They get an email with a link to choose a password.`, '', 'Invite'))) return;
    await a.fn('inviteAccount', { i: { role: p.role, email: p.email, full_name: p.name, owner_id: p.role === 'owner' ? p.recordId : undefined, investor_id: p.role === 'investor' ? p.recordId : undefined } }, (r) => {
      setMsg(r.ok ? { ok: true, text: r.data.existed ? 'They already sign in: linked, no email sent.' : `Invitation sent to ${r.data.email}.` } : { ok: false, text: r.message });
      if (r.ok) ctx.reload();
    });
  };
  return <View style={{ gap: space.xs }}><Button variant="outline" label={a.pending ? 'Inviting' : `Invite to the ${p.role} portal`} busy={a.pending} onPress={() => void go()} testID={p.testId} /><Msg m={msg} /></View>;
};

type Rec = { id: string; name: string; email: string | null };
const FNS: Array<[string, string]> = [['cs', 'Customer service'], ['sales', 'Sales'], ['fleet', 'Fleet'], ['finance', 'Finance'], ['field', 'Field work']];
const ROLE_LABEL: Record<string, string> = { staff: 'Staff', owner: 'Owner on file', investor: 'Investor on file' };

export const InviteForm: ClientComp<{ owners?: Rec[]; investors?: Rec[]; roles?: string[]; testId?: string }> = ({ p, ctx }) => {
  const owners = p.owners ?? []; const investors = p.investors ?? []; const roles = p.roles ?? ['staff', 'owner', 'investor'];
  const a = useAct<{ user_id: string; existed: boolean; email: string }>();
  const [f, setF] = useState({ email: '', full_name: '', role: roles[0] ?? 'staff', functions: ['cs'] as string[], sales_work_mode: 'in_person', field_function: 'driver_detailer', owner_id: '', investor_id: '', phone: '', city: '', started_on: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [agr, setAgr] = useState<string | null>(null);
  const pickRecord = (kind: 'owner' | 'investor', id: string) => {
    const r = (kind === 'owner' ? owners : investors).find((x) => x.id === id);
    setF({ ...f, [`${kind}_id`]: id, email: r?.email ?? f.email, full_name: r?.name ?? f.full_name });
  };
  const submit = () => {
    const staff = f.role === 'staff';
    void a.fn('inviteAccount', { i: { email: f.email, full_name: f.full_name, role: f.role, functions: staff ? f.functions : undefined,
      work_mode: staff && f.functions.includes('sales') ? f.sales_work_mode : undefined,
      basic: staff ? { phone: f.phone.trim() || undefined, city: f.city.trim() || undefined, country: f.city.trim() ? 'CA' : undefined, started_on: f.started_on || undefined } : undefined,
      field_function: staff && f.functions.includes('field') ? f.field_function : undefined,
      owner_id: f.role === 'owner' ? f.owner_id : undefined, investor_id: f.role === 'investor' ? f.investor_id : undefined } }, (r) => {
      if (r.ok) {
        setAgr(f.role === 'staff' ? r.data.user_id : null);
        setMsg({ ok: true, text: r.data.existed ? `${r.data.email} already signs in to CarmaCars: the role is added and no email was sent. Use Send password link if they need one.` : `Invitation sent to ${r.data.email}. The link works for 24 hours; send a new one from the list if it runs out.` });
        setF({ ...f, email: '', full_name: '', owner_id: '', investor_id: '', phone: '', city: '', started_on: '' });
        ctx.reload();
      } else setMsg({ ok: false, text: r.message });
    });
  };
  const opts = (list: Rec[]): Array<[string, string]> => list.map((o) => [o.id, `${o.name}${o.email ? ` (${o.email})` : ''}`]);
  return (
    <View testID={p.testId ?? 'invite-form'} style={{ gap: space.sm }}>
      <Pick label="Role" value={f.role} onChange={(v) => setF({ ...f, role: v })} options={roles.filter((r) => ROLE_LABEL[r]).map((r) => [r, ROLE_LABEL[r]!] as [string, string])} error={a.err('role')}
        help="Admin access is only through rent@carmacars.ca (Settings > Staff and roles > Admin access)." />
      {f.role === 'owner' ? <Pick label="Owner" value={f.owner_id} onChange={(v) => pickRecord('owner', v)} options={opts(owners)} error={a.err('owner_id')}
        help={owners.length ? 'Choose an owner without a sign-in. A new owner applies first: Admin > Owners > Invite an owner.' : 'Every owner on file has a sign-in. A new owner applies first: Admin > Owners > Invite an owner.'} /> : null}
      {f.role === 'investor' ? <Pick label="Investor" value={f.investor_id} onChange={(v) => pickRecord('investor', v)} options={opts(investors)} error={a.err('investor_id')}
        help={investors.length ? 'Choose an investor without a sign-in' : 'Every investor on file has a sign-in'} /> : null}
      <Field label="Name" value={f.full_name} onChangeText={(v) => setF({ ...f, full_name: v })} error={a.err('full_name')} />
      <Field label="Email" value={f.email} onChangeText={(v) => setF({ ...f, email: v })} error={a.err('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
      {f.role === 'staff' ? <>
        <Field label="Phone (optional)" value={f.phone} onChangeText={(v) => setF({ ...f, phone: v })} keyboardType="phone-pad" />
        <Field label="City in Canada (optional)" value={f.city} onChangeText={(v) => setF({ ...f, city: v })} />
        <WhenField label="Start date (optional)" mode="date" value={f.started_on} onChange={(v) => setF({ ...f, started_on: v })} />
        <View testID="inv-functions" style={{ gap: space.xs }}>
          <Small>Staff work</Small>
          {FNS.map(([k, l]) => <Check key={k} label={l} on={f.functions.includes(k)} onChange={(on) => setF({ ...f, functions: on ? [...f.functions, k] : f.functions.filter((c) => c !== k) })} />)}
          {a.err('functions') ? <Small style={{ color: color.red }}>{a.err('functions')}</Small> : null}
        </View>
        {f.functions.includes('sales') ? <Pick label="Sales work" value={f.sales_work_mode} onChange={(v) => setF({ ...f, sales_work_mode: v })} options={[['in_person', 'In person'], ['remote', 'Remote']]} /> : null}
        {f.functions.includes('field') ? <Pick label="Field role" value={f.field_function} onChange={(v) => setF({ ...f, field_function: v })} options={[['driver', 'Driver'], ['detailer', 'Detailer'], ['driver_detailer', 'Driver and detailer']]} error={a.err('field_function')} /> : null}
      </> : null}
      <Row><Button label={a.pending ? 'Inviting' : 'Invite'} busy={a.pending} onPress={submit} /></Row>
      <Msg m={msg} />
      {agr && msg?.ok ? <Button variant="outline" label="Open their agreement in the list" onPress={() => ctx.open(`/admin/settings/staff#staff-agr-${agr}`)} testID="invite-agreement-link" /> : null}
      {agr && msg?.ok ? <View testID="invite-agreement" style={{ gap: space.sm }}>
        <Small>REQ-610: their staff agreement, filled in from the profile and the function defaults. Check the values and send it to sign here.</Small>
        <SendGenerated p={{ docType: 'staff_agreement', who: agr, refresh: ['/admin/settings/staff'] }} ctx={ctx} />
      </View> : null}
    </View>
  );
};
