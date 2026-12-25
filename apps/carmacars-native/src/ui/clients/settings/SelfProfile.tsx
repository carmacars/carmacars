// Mirrors web/src/features/portal/SelfProfile.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Field, H3, Pair, Row, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { space } from '@/theme';
import { identityMode } from '../../../../../../web/src/features/portal/identity.ts';
import { Status, useCall } from './_ui';
import type { ClientComp } from '../types';

interface Data { user_id: string; email: string; display_name: string | null; account_name: string; legal_name: string; pending: { id: string; requested_name: string; requested_dob?: string | null; reason: string | null; requested_at: string } | null; renter?: boolean; date_of_birth?: string | null; identity_locked?: boolean }

type Ident = { legal_name: string; date_of_birth: string | null; identity_locked: boolean; pending: Data['pending'] };

// Mirrors web/src/features/portal/RenterIdentity.tsx: a renter's legal name and date of birth.
function RenterIdentity({ d, reload }: { d: Ident; reload: () => void }) {
  const { busy, call } = useCall();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(d.legal_name);
  const [dob, setDob] = useState(d.date_of_birth ?? '');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const mode = identityMode(d);
  const save = async () => {
    setMsg(null);
    const r = await call<{ saved?: boolean; pending?: boolean }>('ops', 'profile_identity_save', { legal_name: name, date_of_birth: dob, reason });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setOpen(false); setReason('');
    setMsg({ ok: true, text: r.data.pending ? 'Sent. Our team checks it against your licence; your details change once approved.' : 'Saved.' });
    reload();
  };
  return (
    <View testID="renter-identity">
      <Pair k="Date of birth" v={d.date_of_birth ?? 'Not given yet'} />
      {mode === 'pending' ? <Small>{`Correction waiting to be checked against your licence: ${d.pending!.requested_name}${d.pending!.requested_dob ? `, born ${d.pending!.requested_dob}` : ''}.`}</Small> : null}
      {mode !== 'pending' && !open ? (
        <View>
          <Small style={{ marginBottom: space.sm }}>{mode === 'edit' ? 'You can change your name and date of birth until your licence is verified.' : 'Your licence is verified: a change is checked against it by our team.'}</Small>
          <Button label={mode === 'edit' ? 'Edit my name and date of birth' : 'Ask for a correction'} variant="outline" onPress={() => { setOpen(true); setMsg(null); }} testID="ri-open" />
        </View>
      ) : null}
      {open ? (
        <View>
          <Field label="Full legal name" help="As on your driver's licence." error={msg && !msg.ok ? msg.text : undefined} value={name} onChangeText={setName} testID="ri-name" />
          <WhenField label="Date of birth" mode="date" value={dob} onChange={setDob} testID="ri-dob-input" />
          <Small style={{ marginTop: -space.sm, marginBottom: space.md }}>As on your driver's licence.</Small>
          {mode === 'request' ? <Field label="Why it changes" help="For example a typo or a legal name change." value={reason} onChangeText={setReason} testID="ri-reason" /> : null}
          <Row><Button label={busy ? 'Saving' : mode === 'edit' ? 'Save' : 'Send the correction'} busy={busy} onPress={() => void save()} testID="ri-save" /><Button label="Cancel" variant="outline" onPress={() => setOpen(false)} /></Row>
        </View>
      ) : null}
      <Status s={msg?.ok ? msg : null} />
    </View>
  );
}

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
      <H3 style={{ marginBottom: space.md }}>Your name and password</H3>
      <Field label="Display name" help="How you are greeted in your portal. Not used on agreements." error={err('display')} value={display} maxLength={80} onChangeText={setDisplay} testID="sp-display" />
      <Button label={busy ? 'Saving' : 'Save my display name'} busy={busy} onPress={() => void saveDisplay()} testID="sp-display-save" />
      <Status s={at('display')} />
      <Pair k="Legal name" v={data.legal_name} />
      {data.renter ? <RenterIdentity d={{ legal_name: data.legal_name, date_of_birth: data.date_of_birth ?? null, identity_locked: !!data.identity_locked, pending: data.pending }} reload={ctx.reload} />
        : data.pending
        ? <Small>{`Name change waiting for an Admin: ${data.pending.requested_name}.`}</Small>
        : !asking
          ? <View><Small style={{ marginBottom: space.sm }}>The name on your signed agreements is changed by an Admin.</Small><Button label="Request a name change" variant="outline" onPress={() => { setAsking(true); setMsg(null); }} testID="sp-name-open" /></View>
          : <View>
            <Field label="Full legal name" help="As it should appear on your agreements." error={err('name')} value={name} onChangeText={setName} testID="sp-name" />
            <Field label="Why" help="For example a marriage, a legal change or a typo." value={reason} onChangeText={setReason} testID="sp-reason" />
            <Row><Button label={busy ? 'Sending' : 'Send the request'} busy={busy} disabled={!name.trim()} onPress={() => void ask()} testID="sp-name-send" /><Button label="Cancel" variant="outline" onPress={() => { setAsking(false); setMsg(null); }} /></Row>
            {!name.trim() ? <Small>Enter the name first</Small> : null}
          </View>}
      <Status s={at('name')} />
      {p.password !== false ? <Button label="Change my password" variant="outline" style={{ marginTop: space.sm }} onPress={() => ctx.open('/reset-password')} testID="sp-password" /> : null}
    </Card>
  );
};
