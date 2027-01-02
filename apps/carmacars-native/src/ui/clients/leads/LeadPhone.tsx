import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { color, space, TOUCH, type } from '@/theme';
import { Badge, Button, Field, Small, Wrap } from '@/ui/kit';
import type { ClientComp } from '../types';
import { phoneMasked, phoneOwner, t, type LeadRow, type Person } from './model';
import { Choice, MsgLine, said, useLeads, type Msg } from './parts';

// web/src/features/sales-leads/LeadPhone.tsx. A lead's phone: masked as Sales is shown it (REQ-613), or in full with a call
// link (an Admin, customer service, or a salesperson an Admin showed it to). The full number can be selected to copy.
export function PhoneValue({ phone, testId = 'lead-phone' }: { phone: string | null; testId?: string }) {
  if (!phone) return <Text style={[type.body, { color: color.muted }]}>none</Text>;
  if (phoneMasked(phone)) return <Text style={[type.body, { fontVariant: ['tabular-nums'] }]} testID={testId}>{phone}</Text>;
  return (
    <Wrap style={{ alignItems: 'center' }}>
      <Pressable accessibilityRole="link" accessibilityLabel={`Call ${phone}`} onPress={() => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => undefined)}
        style={{ minHeight: TOUCH, justifyContent: 'center' }} testID={testId}>
        <Text selectable style={[type.body, { color: color.ink, fontVariant: ['tabular-nums'], textDecorationLine: 'underline', textDecorationColor: color.red }]}>{phone}</Text>
      </Pressable>
      <Button label="Copy" variant="outline" size="sm" flat style={{ marginBottom: 0 }} onPress={() => void Clipboard.setStringAsync(phone)} testID={`${testId}-copy`} />
    </Wrap>
  );
}

type Lead = Pick<LeadRow, 'id' | 'phone' | 'assigned_to' | 'assigned_name' | 'claim' | 'phone_unlocks' | 'phone_unlocked' | 'phone_ask_open'>;

/** 2870: Show the phone to a salesperson (an Admin), Hide it again; for Sales, the badge and Ask an Admin to show the number. */
export function LeadPhoneAccess({ lead, admin, people, compact = false, reload }: { lead: Lead; admin: boolean; people?: Person[]; compact?: boolean; reload: () => void }) {
  const leads = useLeads();
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [open, setOpen] = useState(false);
  const owner = phoneOwner(lead);
  const ownerDone = owner ? (lead.phone_unlocks ?? []).some((s) => s.to === owner.id) : false;
  const [to, setTo] = useState(owner && !ownerDone ? owner.id : '');
  const [reason, setReason] = useState('');
  if (!lead.phone) return null;
  const shown = lead.phone_unlocks ?? [];
  const run = async (action: string, p: Record<string, unknown>, ok: string) => {
    setPending(true);
    const r = await leads.lead(action, { lead: lead.id, ...p });
    setPending(false);
    setMsg(said(r, ok));
    if (r.ok) { setOpen(false); reload(); }
  };

  if (!admin) {
    if (lead.phone_unlocked) return <Wrap style={{ alignItems: 'center' }}><Badge label="Number shown by an Admin" tone="muted" /><Small>for this lead only.</Small></Wrap>;
    if (!phoneMasked(lead.phone)) return null;
    return (
      <View>
        {lead.phone_ask_open ? <Small>Asked: an Admin has a To do to show you the number.</Small>
          : <Button label="Ask an Admin to show the number" variant="outline" busy={pending} onPress={() => void run('lead_phone_ask', {}, 'Asked. An Admin has a To do on this lead.')} testID="lead-phone-ask" />}
        <MsgLine msg={msg} />
      </View>
    );
  }

  const choices = people ?? [];
  const already = new Set(shown.map((s) => s.to));
  return (
    <View testID="lead-phone-access">
      {newestFirst(shown, 'at').map((s) => (
        <View key={s.to} style={{ marginBottom: space.sm }}>
          <Text style={type.small}>Phone shown in full to <Text style={{ color: color.ink, fontWeight: '700' }}>{s.name}</Text> since {t(s.at)} (by {s.by}){s.reason ? `: ${s.reason}` : ''}.</Text>
          <Button label="Hide it again" variant="outline" busy={pending} onPress={() => void run('lead_phone_hide', { to: s.to }, 'Hidden again.')} testID="lead-phone-hide" />
        </View>))}
      {lead.phone_ask_open ? <Small>A salesperson asked to see this number.</Small> : null}
      {owner && !ownerDone && (compact || !choices.length)
        ? <Button label={`Show the phone to ${owner.name}`} variant="outline" busy={pending} onPress={() => void run('lead_phone_unlock', { to: owner.id }, `Shown to ${owner.name}.`)} testID="lead-phone-show" />
        : !compact && choices.length > 0 ? <Button label={owner && !ownerDone ? `Show the phone to ${owner.name}` : 'Show the phone to a salesperson'} variant="ghost" disabled={pending}
          onPress={() => setOpen(!open)} testID="lead-phone-show" /> : null}
      {open && !compact ? (
        <View>
          <Choice label="Show the full number to" value={to} onChange={setTo} options={choices.filter((p) => !already.has(p.id)).map((p) => [p.id, p.name])} />
          <Field label="Reason (optional, kept in the audit log)" value={reason} onChangeText={setReason} maxLength={300} />
          <Button label="Show the phone" busy={pending} disabled={!to} onPress={() => void run('lead_phone_unlock', { to, reason }, 'Shown.')} testID="lead-phone-show-go" />
          {!to ? <Small>Choose a salesperson</Small> : null}
        </View>) : null}
      <MsgLine msg={msg} />
    </View>
  );
}

export const PhoneValueClient: ClientComp<{ phone: string | null; testId?: string }> = ({ p }) => <PhoneValue phone={p.phone} testId={p.testId} />;
export const LeadPhoneAccessClient: ClientComp<{ lead: Lead; admin: boolean; people?: Person[]; compact?: boolean }> = ({ p, ctx }) =>
  <LeadPhoneAccess lead={p.lead} admin={p.admin} people={p.people} compact={p.compact} reload={ctx.reload} />;
