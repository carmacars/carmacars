// Mirrors web/src/features/portal/ChangeEmail.tsx, with the same words (features/app-words/owner-account.ts SIGN_IN).
// Build once (REQ-791): the one email change of the app, for every portal (Sign-in settings, the account profile, the
// investor profile without sign-in settings). The new address gets a confirmation link, the old one is told, and the
// account changes only once the link is opened (the site's changeAccountEmail, through settings.changeAccountEmail).
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Field, Notice, Row, Small } from '@/ui/kit';
import { SIGN_IN as W } from '../../../../../../web/src/features/app-words/owner-account.ts';
import { useCall } from './_ui';
import type { ClientComp } from '../types';

export const ChangeEmail: ClientComp<{ current: string | null }> = ({ p: { current }, ctx }) => {
  const { busy, fn } = useCall();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const back = /[?&]email=([a-z]+)/.exec(ctx.path)?.[1];
  const send = async () => {
    setMsg(null);
    const r = await fn<{ email: string }>('settings.changeAccountEmail', { email });
    if (!r.ok) { setMsg({ ok: false, text: r.fieldErrors?.email ?? r.message }); return; }
    setOpen(false); setEmail('');
    setMsg({ ok: true, text: W.linkSent(r.data.email, current ?? W.oldAddress) });
    ctx.reload();
  };
  return (
    <View testID="change-email">
      {back === 'changed' ? <Notice tone="ok">{W.emailChanged}</Notice> : null}
      {back === 'waiting' ? <Notice tone="ok">{W.emailWaiting}</Notice> : null}
      {msg?.ok ? <Notice tone="ok">{msg.text}</Notice> : null}
      {!open ? <Button label={W.changeEmail} variant="outline" onPress={() => { setOpen(true); setMsg(null); }} testID="change-email-open" />
        : <View>
          <Field label={W.newEmail} help={W.newEmailHint} error={msg && !msg.ok ? msg.text : undefined} keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail} testID="change-email-input" />
          <Row><Button label={busy ? W.sendingCode : W.sendLink} busy={busy} disabled={!email.trim()} onPress={() => void send()} testID="change-email-send" /><Button label={W.cancel} variant="outline" onPress={() => { setOpen(false); setMsg(null); }} /></Row>
          {!email.trim() ? <Small>{W.emailFirst}</Small> : null}
        </View>}
    </View>
  );
};
