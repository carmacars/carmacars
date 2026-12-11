// Mirrors web/src/features/portal/SignInSettings.tsx (and its ChangeEmail)
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Card, Field, H3, Notice, Pair, Row, Small, Check } from '@/ui/kit';
import { Pick, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

interface State { email: string | null; email_verified: boolean; phone: string | null; phone_verified: boolean; phone_on_file: string | null; preferred: 'email' | 'phone'; us_allowed: boolean; enabled: boolean }
// the website's phone helpers (features/auth/phone.ts)
function toE164(input: string | null | undefined): string | null {
  const raw = String(input ?? '').trim(); const d = raw.replace(/\D/g, '');
  if (/^[2-9]\d{9}$/.test(d)) return `+1${d}`;
  if (/^1[2-9]\d{9}$/.test(d)) return `+${d}`;
  if (raw.startsWith('+') && d.length >= 8 && d.length <= 15 && d[0] !== '0') return `+${d}`;
  return null;
}
function formatPhone(input: string | null | undefined): string {
  const n = toE164(input); if (!n) return String(input ?? '');
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(n);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n;
}
const cleanCode = (input: string | null | undefined): string | null => { const d = String(input ?? '').replace(/[\s-]/g, ''); return /^\d{6}$/.test(d) ? d : null; };

function ChangeEmail({ current, path, reload }: { current: string; path: string; reload: () => void }) {
  const { busy, fn } = useCall();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const back = /[?&]email=([a-z]+)/.exec(path)?.[1];
  const send = async () => {
    setMsg(null);
    const r = await fn<{ email: string }>('settings.changeAccountEmail', { email });
    if (!r.ok) { setMsg({ ok: false, text: r.fieldErrors?.email ?? r.message }); return; }
    setOpen(false); setEmail('');
    setMsg({ ok: true, text: `We emailed ${r.data.email} a link to confirm it, and told ${current}. You keep signing in with ${current} until the link is opened.` });
    reload();
  };
  return (
    <View testID="change-email">
      {back === 'changed' ? <Notice tone="ok">Your email is changed. Sign in with the new address from now on.</Notice> : null}
      {back === 'waiting' ? <Notice tone="ok">One link is confirmed. Open the link sent to the other address too, and the change is made.</Notice> : null}
      {msg?.ok ? <Notice tone="ok">{msg.text}</Notice> : null}
      {!open ? <Button label="Change my email" variant="outline" onPress={() => { setOpen(true); setMsg(null); }} testID="change-email-open" />
        : <View>
          <Field label="New email" help="We send a link to confirm it to this address and tell your current one. Nothing changes until the link is opened." error={msg && !msg.ok ? msg.text : undefined} keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} testID="change-email-input" />
          <Row><Button label={busy ? 'Sending' : 'Send the link'} busy={busy} disabled={!email.trim()} onPress={() => void send()} testID="change-email-send" /><Button label="Cancel" variant="outline" onPress={() => { setOpen(false); setMsg(null); }} /></Row>
          {!email.trim() ? <Small>Enter the email address first</Small> : null}
        </View>}
    </View>
  );
}

export const SignInSettings: ClientComp<{ state: State }> = ({ p, ctx }) => {
  const { state } = p;
  const { busy, fn } = useCall();
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState(state.phone_on_file ? formatPhone(state.phone_on_file) : '');
  const [sentTo, setSentTo] = useState<{ phone: string; display: string } | null>(null);
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const [preferred, setPreferred] = useState(state.preferred);
  const [contact, setContact] = useState(state.phone_on_file && !state.phone_verified ? state.phone_on_file : '');
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => { if (!sentAt) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [sentAt]);
  const wait = sentAt ? Math.max(0, 30 - Math.floor((Math.max(now, sentAt) - sentAt) / 1000)) : 0;
  const err = (f: string) => (msg && !msg.ok && msg.field === f ? msg.text : undefined);

  const saveContact = async () => {
    setMsg(null);
    const r = await fn<{ display?: string }>('settings.saveContactPhone', { phone: contact });
    if (!r.ok) { setMsg({ ok: false, text: r.message, field: r.fieldErrors?.phone ? 'contact' : undefined }); return; }
    setMsg({ ok: true, text: `${r.data?.display ?? contact} is saved as your contact number.` }); ctx.reload();
  };
  const ask = async (again = false) => {
    setMsg(null);
    const r = await fn<{ phone: string; display: string }>('settings.requestPhoneCode', { phone: again && sentTo ? sentTo.phone : phone, purpose: 'add' });
    if (!r.ok) { setMsg({ ok: false, text: r.message, field: !again && r.fieldErrors?.phone ? 'phone' : undefined }); return; }
    setSentTo(r.data); setCode(''); setSentAt(Date.now()); setNow(Date.now());
    if (again) setMsg({ ok: true, text: `A new code is on its way to ${r.data.display}. Use the newest text.` });
  };
  const keepWithoutCode = async () => {
    if (!sentTo) return;
    setMsg(null);
    const r = await fn<{ display?: string }>('settings.saveContactPhone', { phone: sentTo.phone });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setAdding(false); setSentTo(null);
    setMsg({ ok: true, text: `${r.data?.display ?? sentTo.display} is saved as your contact number (not verified): calls from the site ring it. To sign in with it, verify it later with a code.` }); ctx.reload();
  };
  const check = async (v = code) => {
    setMsg(null);
    if (!sentTo || !cleanCode(v)) { setMsg({ ok: false, text: 'Enter the 6 digits from the text.', field: 'code' }); return; }
    const r = await fn<{ phone?: string }>('settings.verifyPhoneCode', { phone: sentTo.phone, code: v, purpose: 'add' });
    if (!r.ok) { setMsg({ ok: false, text: r.message, field: r.fieldErrors?.code ? 'code' : undefined }); return; }
    setAdding(false); setSentTo(null); setMsg({ ok: true, text: `${r.data?.phone ?? sentTo.display} is verified. You can sign in with it.` }); ctx.reload();
  };
  const choose = async (m: 'email' | 'phone') => {
    const was = preferred; setPreferred(m); setMsg(null);
    const r = await fn('settings.setSignInMethod', { method: m });
    if (!r.ok) { setPreferred(was); setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: m === 'phone' ? 'You sign in with your phone number. The sign-in page opens on it.' : 'You sign in with your email and password.' });
  };
  const addEmail = async () => {
    setMsg(null);
    const r = await fn<{ email: string }>('settings.saveAccountEmail', { email });
    if (!r.ok) { setMsg({ ok: false, text: r.message, field: 'email' }); return; }
    setMsg({ ok: true, text: `Saved. We emailed ${r.data.email} a link to confirm it.` }); ctx.reload();
  };
  const top: Say = msg && !msg.field ? { ok: msg.ok, text: msg.text } : null;

  return (
    <Card testID="signin-settings">
      <H3>Sign-in</H3>
      <Pair k="Email" v={state.email ? `${state.email}${state.email_verified ? '' : ' (not confirmed yet: open the link we emailed)'}` : 'None yet'} />
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <View style={{ flex: 1 }}><Pair k="Phone" v={state.phone_verified && state.phone ? formatPhone(state.phone) : state.phone_on_file ? `${formatPhone(state.phone_on_file)} (contact number, not verified)` : 'Not added'} /></View>
        {state.phone_verified && state.phone ? <Badge label="Verified" tone="ok" /> : null}
      </View>
      {state.email ? <ChangeEmail current={state.email} path={ctx.path} reload={ctx.reload} /> : null}
      <Status s={top} />

      {state.enabled && !adding ? <Button label={state.phone_verified ? 'Change my phone number' : 'Add and verify my phone number'} variant="outline" onPress={() => { setAdding(true); setMsg(null); }} testID="phone-add" /> : null}
      {adding ? (
        <View accessibilityLabel="Verify a phone number">
          {!sentTo ? (
            <View>
              <Field label="Phone number" keyboardType="phone-pad" value={phone} onChangeText={setPhone} error={err('phone')} help={state.us_allowed ? 'Canadian and US mobile numbers. We text you a 6-digit code.' : 'Canadian mobile numbers. We text you a 6-digit code.'} />
              <Row><Button label={busy ? 'Sending' : 'Text me a code'} busy={busy} onPress={() => void ask()} testID="phone-send" /><Button label="Cancel" variant="outline" onPress={() => { setAdding(false); setMsg(null); }} /></Row>
            </View>
          ) : (
            <View>
              <Small>{`We texted a 6-digit code to ${sentTo.display}.`}</Small>
              <Field label="6-digit code" keyboardType="number-pad" textContentType="oneTimeCode" autoFocus value={code} error={err('code')} onChangeText={(v) => { setCode(v); if (cleanCode(v) && !busy) void check(v); }} />
              <Row><Button label={busy ? 'Checking' : 'Verify'} busy={busy} onPress={() => void check()} testID="phone-verify" /><Button label="Use another number" variant="outline" onPress={() => { setSentTo(null); setSentAt(0); setMsg(null); }} /></Row>
              <View testID="phone-no-code">
                <Small>No text yet? Texts can take a minute. Check the number above is your mobile.</Small>
                <Row style={{ flexWrap: 'wrap' }}>
                  <Button label={wait > 0 ? `Resend the code (${wait}s)` : 'Resend the code'} variant="outline" disabled={busy || wait > 0} onPress={() => void ask(true)} testID="phone-resend" />
                  {!state.phone_verified ? <Button label="Save it without a code" variant="ghost" disabled={busy} onPress={() => void keepWithoutCode()} testID="phone-keep-unverified" /> : null}
                </Row>
                {wait > 0 ? <Small>Wait for the countdown to end</Small> : null}
                {!state.phone_verified ? <Small>Saved without a code, the number is your contact number: calls from the site ring it, but you cannot sign in with it until it is verified.</Small> : null}
              </View>
            </View>
          )}
        </View>
      ) : null}

      {!state.phone_verified ? (
        <View testID="contact-phone-form">
          <Field label="Number outside Canada, or the code never arrives? Save it as your contact number" error={err('contact')} keyboardType="phone-pad" placeholder="+63 917 123 4567" value={contact} onChangeText={setContact} testID="contact-phone"
            help={state.phone_on_file ? `On file: ${formatPhone(state.phone_on_file)} (not verified). Include the country code, for example +63 917 123 4567. No code is texted.` : 'Include the country code, for example +63 917 123 4567. No code is texted; it is used to reach you, not to sign in.'} />
          <Button label="Save my contact number" variant="outline" busy={busy} onPress={() => void saveContact()} testID="contact-phone-save" />
        </View>
      ) : null}

      {!state.email ? (
        <View accessibilityLabel="Add an email">
          <Field label="Email" error={err('email')} help="For receipts and messages. Needed before your first payment." keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} testID="signin-email-input" />
          <Button label="Save my email" busy={busy} onPress={() => void addEmail()} />
        </View>
      ) : null}

      <Pick label="Sign in with" value={preferred} disabled={busy}
        options={[['phone', 'My phone number (a code by text)'], ['email', 'My email and password']]} onChange={(m) => { if ((m === 'phone' && state.phone_verified) || (m === 'email' && state.email)) void choose(m); }} />
      <Small>{state.phone_verified ? 'Both keep working; this is the one the sign-in page opens on.' : 'Verify a phone number to sign in with a texted code.'}</Small>
    </Card>
  );
};
