// Mirrors web/src/features/portal/SelfProfile.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Field, H3, Pair, Row, Small } from '@/ui/kit';
import { Status, useCall } from './_ui';
import type { ClientComp } from '../types';

interface Data { user_id: string; email: string; display_name: string | null; account_name: string; legal_name: string; pending: { id: string; requested_name: string; requested_dob?: string | null; reason: string | null; requested_at: string } | null; renter?: boolean; date_of_birth?: string | null; identity_locked?: boolean }

export const SelfProfile: ClientComp<{ data: Data; password?: boolean }> = ({ p, ctx }) => {
  const { data } = p;
  const { busy, call } = useCall();
  const [display, setDisplay] = useState(data.display_name ?? '');
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; where: 'display' | 'name' } | null>(null);
  const saveDisplay = async () => {
    setMsg(null);
    const r = await call('ops', 'display_name_save', { display_name: display });
    if (!r.ok) { setMsg({ ok: false, text: r.message, where: 'display' }); return; }
    setMsg({ ok: true, text: display.trim() ? `Saved. You are greeted as ${display.trim()}.` : 'Saved. Your name is used as it is on file.', where: 'display' });
    ctx.reload();
  };
  const ask = async () => {
    setMsg(null);
    const r = await call('ops', 'name_change_request', { requested_name: name, reason });
    if (!r.ok) { setMsg({ ok: false, text: r.message, where: 'name' }); return; }
    setAsking(false); setName(''); setReason('');
    setMsg({ ok: true, text: 'Sent. An Admin reviews it and your name changes on your agreements once approved.', where: 'name' });
    ctx.reload();
  };
  const err = (w: 'display' | 'name') => (msg && !msg.ok && msg.where === w ? msg.text : undefined);
  const at = (w: 'display' | 'name') => (msg?.ok && msg.where === w ? { ok: true, text: msg.text } : null);
  return (
    <Card testID="self-profile">
      <H3>Your name and password</H3>
      <Field label="Display name" help="How you are greeted in your portal. Not used on agreements." error={err('display')} value={display} maxLength={80} onChangeText={setDisplay} testID="sp-display" />
      <Button label={busy ? 'Saving' : 'Save my display name'} busy={busy} onPress={() => void saveDisplay()} testID="sp-display-save" />
      <Status s={at('display')} />
      <Pair k="Legal name" v={data.legal_name} />
      {data.pending
        ? <Small>{`Name change waiting for an Admin: ${data.pending.requested_name}.`}</Small>
        : !asking
          ? <View><Small>The name on your signed agreements is changed by an Admin.</Small><Button label="Request a name change" variant="outline" onPress={() => { setAsking(true); setMsg(null); }} testID="sp-name-open" /></View>
          : <View>
            <Field label="Full legal name" help="As it should appear on your agreements." error={err('name')} value={name} onChangeText={setName} testID="sp-name" />
            <Field label="Why" help="For example a marriage, a legal change or a typo." value={reason} onChangeText={setReason} testID="sp-reason" />
            <Row><Button label={busy ? 'Sending' : 'Send the request'} busy={busy} disabled={!name.trim()} onPress={() => void ask()} testID="sp-name-send" /><Button label="Cancel" variant="ghost" onPress={() => { setAsking(false); setMsg(null); }} /></Row>
            {!name.trim() ? <Small>Enter the name first</Small> : null}
          </View>}
      <Status s={at('name')} />
      {p.password !== false ? <Button label="Change my password" variant="outline" onPress={() => ctx.open('/reset-password')} testID="sp-password" /> : null}
    </Card>
  );
};
