import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { CHANNEL_HINT, CHANNEL_LABEL, cleanCode, formatPhone, identityMode, nowWords, quietWords, REACH_CHANNELS, whyNotWords, type AccReach, type AccSelf, type AccSignIn, type ReachChannel } from '@/logic/account/shared';
import { openSite } from '@/native';
import { color, font, space, type } from '@/theme';
import { Badge, Button, Field, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { Dl, Radio, Say, Section } from '@/ui/account/parts';

// The cards of Account > Profile that act at once (web features/portal: SelfProfile, RenterIdentity, SignInSettings,
// ChangeEmail, NotifyChannel), with the site's words. Each sends one account.profileAct and reloads the page's data.
type Msg = { ok: boolean; text: string; where?: string } | null;
type Act = (action: string, p: Record<string, unknown>) => Promise<{ ok: true; data: unknown } | { ok: false; message: string; fieldErrors?: Record<string, string> }>;
function useProfileAct(): Act {
  const { api } = useApp();
  return async (action, p) => {
    const r = await api.call('account.profileAct', { body: { action: action as never, p } });
    return r.ok ? { ok: true, data: r.data } : { ok: false, message: r.message, fieldErrors: r.fieldErrors };
  };
}
const Line = ({ m }: { m: Msg }) => (m ? <View style={{ marginBottom: space.sm }}><Say tone={m.ok ? 'ok' : 'bad'}>{m.text}</Say></View> : null);

// ---------------------------------------------------------------- Your name and password
export function SelfProfileCard({ data, onSaved, delay }: { data: AccSelf; onSaved: () => void; delay?: number }) {
  const { config } = useApp();
  const act = useProfileAct();
  const [busy, setBusy] = useState<string | null>(null);
  const [display, setDisplay] = useState(data.display_name ?? '');
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const saveDisplay = async () => {
    setMsg(null); setBusy('display');
    const r = await act('display_name', { display_name: display });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message, where: 'display' }); return; }
    setMsg({ ok: true, text: display.trim() ? `Saved. You are greeted as ${display.trim()}.` : 'Saved. Your name is used as it is on file.', where: 'display' });
    onSaved();
  };
  const ask = async () => {
    setMsg(null); setBusy('name');
    const r = await act('name_change', { requested_name: name, reason });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message, where: 'name' }); return; }
    setAsking(false); setName(''); setReason('');
    setMsg({ ok: true, text: 'Sent. An Admin reviews it and your name changes on your agreements once approved.', where: 'name' });
    onSaved();
  };
  const err = (w: string) => (msg && !msg.ok && msg.where === w ? msg.text : null);
  return (
    <Section title="Your name and password" testID="self-profile" delay={delay}>
      <Field label="Display name" help="How you are greeted in your portal. Not used on agreements." error={err('display')} value={display} maxLength={80} onChangeText={setDisplay} testID="sp-display" />
      <Button label={busy === 'display' ? 'Saving' : 'Save my display name'} busy={busy === 'display'} onPress={() => void saveDisplay()} testID="sp-display-save" />
      {msg?.ok && msg.where === 'display' ? <Line m={msg} /> : null}
      <Dl rows={[['Legal name', data.legal_name]]} />
      {data.renter ? <RenterIdentity d={{ legal_name: data.legal_name, date_of_birth: data.date_of_birth ?? null, identity_locked: !!data.identity_locked, pending: data.pending }} onSaved={onSaved} />
        : data.pending ? <View testID="sp-pending"><Small>Name change waiting for an Admin: {data.pending.requested_name}.</Small></View>
        : !asking ? (<>
          <Small>The name on your signed agreements is changed by an Admin.</Small>
          <Button variant="ghost" label="Request a name change" onPress={() => { setAsking(true); setMsg(null); }} testID="sp-name-open" />
        </>) : (<>
          <Field label="Full legal name" help="As it should appear on your agreements." error={err('name')} value={name} onChangeText={setName} autoComplete="name" testID="sp-name" />
          <Field label="Why" help="For example a marriage, a legal change or a typo." value={reason} onChangeText={setReason} testID="sp-reason" />
          <Button label={busy === 'name' ? 'Sending' : 'Send the request'} busy={busy === 'name'} disabled={!name.trim()} hint={!name.trim() ? 'Enter the name first' : undefined} onPress={() => void ask()} testID="sp-name-send" />
          <Button variant="ghost" label="Cancel" onPress={() => { setAsking(false); setMsg(null); }} />
        </>)}
      {msg?.ok && msg.where === 'name' ? <Line m={msg} /> : null}
      <Button variant="ghost" label="Change my password" onPress={() => void openSite('/reset-password', config?.site_url)} testID="sp-password" />
    </Section>
  );
}

function RenterIdentity({ d, onSaved }: { d: { legal_name: string; date_of_birth: string | null; identity_locked: boolean; pending: AccSelf['pending'] }; onSaved: () => void }) {
  const act = useProfileAct();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(d.legal_name);
  const [dob, setDob] = useState(d.date_of_birth ?? '');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const mode = identityMode(d);
  const save = async () => {
    setMsg(null); setBusy(true);
    const r = await act('identity', { legal_name: name, date_of_birth: dob, reason });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setOpen(false); setReason('');
    setMsg({ ok: true, text: (r.data as { pending?: boolean }).pending ? 'Sent. Our team checks it against your licence; your details change once approved.' : 'Saved.' });
    onSaved();
  };
  return (
    <View testID="renter-identity">
      <Dl rows={[['Date of birth', d.date_of_birth ?? 'Not given yet']]} />
      {mode === 'pending' ? <View testID="ri-pending"><Small>Correction waiting to be checked against your licence: {d.pending!.requested_name}{d.pending!.requested_dob ? `, born ${d.pending!.requested_dob}` : ''}.</Small></View> : null}
      {mode !== 'pending' && !open ? (<>
        <Small>{mode === 'edit' ? 'You can change your name and date of birth until your licence is verified.' : 'Your licence is verified: a change is checked against it by our team.'}</Small>
        <Button variant="ghost" label={mode === 'edit' ? 'Edit my name and date of birth' : 'Ask for a correction'} onPress={() => { setOpen(true); setMsg(null); }} testID="ri-open" />
      </>) : null}
      {open ? (<>
        <Field label="Full legal name" help="As on your driver's licence." error={msg && !msg.ok ? msg.text : null} value={name} onChangeText={setName} testID="ri-name" />
        <WhenField label="Date of birth" mode="date" value={dob} onChange={setDob} testID="ri-dob-input" />
        <Small style={{ marginTop: -space.sm, marginBottom: space.md }}>As on your driver&apos;s licence.</Small>
        {mode === 'request' ? <Field label="Why it changes" help="For example a typo or a legal name change." value={reason} onChangeText={setReason} testID="ri-reason" /> : null}
        <Button label={busy ? 'Saving' : mode === 'edit' ? 'Save' : 'Send the correction'} busy={busy} onPress={() => void save()} testID="ri-save" />
        <Button variant="ghost" label="Cancel" onPress={() => setOpen(false)} />
      </>) : null}
      {msg?.ok ? <Line m={msg} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- Sign-in
export function SignInCard({ state, onSaved, delay }: { state: AccSignIn; onSaved: () => void; delay?: number }) {
  const act = useProfileAct();
  const [pending, setPending] = useState(false);
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState(state.phone_on_file ? formatPhone(state.phone_on_file) : '');
  const [sentTo, setSentTo] = useState<{ phone: string; display: string } | null>(null);
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [preferred, setPreferred] = useState(state.preferred);
  const [contact, setContact] = useState(state.phone_on_file && !state.phone_verified ? state.phone_on_file : '');
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!sentAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sentAt]);
  const wait = sentAt ? Math.max(0, 30 - Math.floor((Math.max(now, sentAt) - sentAt) / 1000)) : 0;
  const run = async <T,>(action: string, p: Record<string, unknown>, done: (d: T) => void, field?: (fe: Record<string, string> | undefined) => string | undefined) => {
    setMsg(null); setPending(true);
    const r = await act(action, p);
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message, where: field?.(r.fieldErrors) }); return false; }
    done(r.data as T);
    return true;
  };
  const saveContact = () => run<{ display?: string }>('contact_phone', { phone: contact }, (d) => { setMsg({ ok: true, text: `${d?.display ?? contact} is saved as your contact number.` }); onSaved(); }, (fe) => (fe?.phone ? 'contact' : undefined));
  const ask = (again = false) => run<{ phone: string; display: string }>('phone_code', { phone: again && sentTo ? sentTo.phone : phone }, (d) => {
    setSentTo(d); setCode(''); setSentAt(Date.now()); setNow(Date.now());
    if (again) setMsg({ ok: true, text: `A new code is on its way to ${d.display}. Use the newest text.` });
  }, (fe) => (!again && fe?.phone ? 'phone' : undefined));
  const keepWithoutCode = () => sentTo ? run<{ display?: string }>('contact_phone', { phone: sentTo.phone }, (d) => {
    setAdding(false); setSentTo(null);
    setMsg({ ok: true, text: `${d?.display ?? sentTo.display} is saved as your contact number (not verified): calls from the site ring it. To sign in with it, verify it later with a code.` });
    onSaved();
  }) : Promise.resolve(false);
  const check = (v = code) => {
    if (!sentTo || !cleanCode(v)) { setMsg({ ok: false, text: 'Enter the 6 digits from the text.', where: 'code' }); return Promise.resolve(false); }
    return run<{ phone?: string }>('phone_verify', { phone: sentTo.phone, code: v }, (d) => {
      setAdding(false); setSentTo(null); setMsg({ ok: true, text: `${d?.phone ?? sentTo.display} is verified. You can sign in with it.` }); onSaved();
    }, (fe) => (fe?.code ? 'code' : undefined));
  };
  const choose = async (m: 'email' | 'phone') => {
    const was = preferred; setPreferred(m);
    const ok = await run('sign_in_with', { method: m }, () => setMsg({ ok: true, text: m === 'phone' ? 'You sign in with your phone number. The sign-in page opens on it.' : 'You sign in with your email and password.' }));
    if (!ok) setPreferred(was);
  };
  const addEmail = () => run<{ email: string }>('add_email', { email }, (d) => { setMsg({ ok: true, text: `Saved. We emailed ${d.email} a link to confirm it.` }); onSaved(); }, () => 'email');
  const err = (f: string) => (msg && !msg.ok && msg.where === f ? msg.text : null);

  return (
    <Section title="Sign-in" testID="signin-settings" delay={delay}>
      <Dl rows={[
        ['Email', state.email ? `${state.email}${state.email_verified ? '' : ' (not confirmed yet: open the link we emailed)'}` : 'None yet'],
        ['Phone', state.phone_verified && state.phone
          ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><Text style={[type.body, { color: color.ink }]}>{formatPhone(state.phone)}</Text><Badge label="Verified" tone="ok" /></View>
          : state.phone_on_file ? `${formatPhone(state.phone_on_file)} (contact number, not verified)` : 'Not added']]} />
      {state.email ? <ChangeEmail current={state.email} onSaved={onSaved} /> : null}
      {msg && !msg.where ? <Line m={msg} /> : null}

      {state.enabled && !adding ? <Button variant="ghost" label={state.phone_verified ? 'Change my phone number' : 'Add and verify my phone number'} onPress={() => { setAdding(true); setMsg(null); }} testID="phone-add" /> : null}
      {adding ? (!sentTo ? (<>
        <Field label="Mobile number" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" value={phone} onChangeText={setPhone} error={err('phone')}
          help={state.us_allowed ? 'Canadian and US mobile numbers. We text you a 6-digit code.' : 'Canadian mobile numbers. We text you a 6-digit code.'} testID="si-phone" />
        <Button label={pending ? 'Sending' : 'Text me a code'} busy={pending} onPress={() => void ask()} testID="phone-send" />
        <Button variant="ghost" label="Cancel" onPress={() => { setAdding(false); setMsg(null); }} />
      </>) : (<>
        <Text style={[type.body, { marginBottom: space.sm }]} testID="phone-sent">We texted a 6-digit code to <Text style={{ fontFamily: font.semi, color: color.ink }}>{sentTo.display}</Text>.</Text>
        <Field label="Code" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} autoFocus value={code} error={err('code')}
          onChangeText={(v) => { setCode(v); if (cleanCode(v) && !pending) void check(v); }} testID="si-code" />
        <Button label={pending ? 'Checking' : 'Verify'} busy={pending} onPress={() => void check()} testID="phone-verify" />
        <Button variant="ghost" label="Use another number" onPress={() => { setSentTo(null); setSentAt(0); setMsg(null); }} />
        <View testID="phone-no-code">
          <Small>No text yet? Texts can take a minute. Check the number above is your mobile.</Small>
          <Button variant="ghost" label={wait > 0 ? `Resend the code (${wait}s)` : 'Resend the code'} disabled={pending || wait > 0} hint={wait > 0 ? 'Wait for the countdown to end' : undefined} onPress={() => void ask(true)} testID="phone-resend" />
          {!state.phone_verified ? (<>
            <Button variant="outline" label="Save it without a code" disabled={pending} onPress={() => void keepWithoutCode()} testID="phone-keep-unverified" />
            <Small>Saved without a code, the number is your contact number: calls from the site ring it, but you cannot sign in with it until it is verified.</Small>
          </>) : null}
        </View>
      </>)) : null}

      {!state.phone_verified ? (
        <View testID="contact-phone-form" style={{ marginTop: space.md }}>
          <Field label="Number outside Canada, or the code never arrives? Save it as your contact number" keyboardType="phone-pad" autoComplete="tel" value={contact} placeholder="+63 917 123 4567"
            onChangeText={setContact} error={err('contact')} testID="contact-phone"
            help={state.phone_on_file ? `On file: ${formatPhone(state.phone_on_file)} (not verified). Include the country code, for example +63 917 123 4567. No code is texted.` : 'Include the country code, for example +63 917 123 4567. No code is texted; it is used to reach you, not to sign in.'} />
          <Button variant="ghost" label="Save my contact number" disabled={pending} onPress={() => void saveContact()} testID="contact-phone-save" />
        </View>) : null}

      {!state.email ? (<>
        <Field label="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail} error={err('email')} help="For receipts and messages. Needed before your first payment." testID="signin-email-input" />
        <Button label="Save my email" disabled={pending} onPress={() => void addEmail()} />
      </>) : null}

      <View accessibilityRole="radiogroup" accessibilityLabel="Sign in with" style={{ marginTop: space.md }}>
        <Text style={[type.label, { marginBottom: space.xs }]}>Sign in with</Text>
        <Radio label="My phone number (a code by text)" on={preferred === 'phone'} disabled={pending || !state.phone_verified} onPress={() => void choose('phone')} testID="pref-phone" />
        <Radio label="My email and password" on={preferred === 'email'} disabled={pending || !state.email} onPress={() => void choose('email')} testID="pref-email" />
        <Small>{state.phone_verified ? 'Both keep working; this is the one the sign-in page opens on.' : 'Verify a phone number to sign in with a texted code.'}</Small>
      </View>
    </Section>
  );
}

function ChangeEmail({ current, onSaved }: { current: string | null; onSaved: () => void }) {
  const act = useProfileAct();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const send = async () => {
    setMsg(null); setPending(true);
    const r = await act('change_email', { email });
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: r.fieldErrors?.email ?? r.message }); return; }
    setOpen(false); setEmail('');
    const to = (r.data as { email: string }).email;
    setMsg({ ok: true, text: `We emailed ${to} a link to confirm it, and told ${current ?? 'your old address'}. You keep signing in with ${current ?? 'your old address'} until the link is opened.` });
    onSaved();
  };
  return (
    <View testID="change-email">
      {msg?.ok ? <Line m={msg} /> : null}
      {!open ? <Button variant="ghost" label="Change my email" onPress={() => { setOpen(true); setMsg(null); }} testID="change-email-open" /> : (<>
        <Field label="New email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail} error={msg && !msg.ok ? msg.text : null}
          help="We send a link to confirm it to this address and tell your current one. Nothing changes until the link is opened." testID="change-email-input" />
        <Button label={pending ? 'Sending' : 'Send the link'} busy={pending} disabled={!email.trim()} hint={!email.trim() ? 'Enter the email address first' : undefined} onPress={() => void send()} testID="change-email-send" />
        <Button variant="ghost" label="Cancel" onPress={() => { setOpen(false); setMsg(null); }} />
      </>)}
    </View>
  );
}

// ---------------------------------------------------------------- Messages: how should we reach you?
export function ChannelCard({ reach, onSaved, delay }: { reach: AccReach; onSaved: () => void; delay?: number }) {
  const act = useProfileAct();
  const [pending, setPending] = useState(false);
  const [value, setValue] = useState<ReachChannel>(reach.wanted);
  const [state, setState] = useState<AccReach>(reach);
  const [msg, setMsg] = useState<Msg>(null);
  const choose = async (c: ReachChannel) => {
    const was = value;
    setValue(c); setMsg(null); setPending(true);
    const r = await act('channel', { channel: c });
    setPending(false);
    if (!r.ok) { setValue(was); setMsg({ ok: false, text: r.message }); return; }
    const d = r.data as AccReach;
    setState(d);
    setMsg({ ok: true, text: `Saved. ${nowWords(d)}` });
    onSaved();
  };
  const why = whyNotWords(state.why_not, state.our_number);
  return (
    <Section title="Messages" testID="notify-channel" delay={delay}>
      <View accessibilityRole="radiogroup" accessibilityLabel="How should we reach you?" testID="channel">
        <Text style={[type.label, { marginBottom: space.xs }]}>How should we reach you?</Text>
        {REACH_CHANNELS.map((c) => <Radio key={c} label={CHANNEL_LABEL[c]} body={CHANNEL_HINT[c]} on={value === c} disabled={pending} onPress={() => void choose(c)} testID={`channel-${c}`} />)}
        {value !== 'email' && state.enabled !== false ? <Small style={{ marginBottom: space.sm }}>{quietWords(state.quiet_from, state.quiet_until)} Reply STOP to any text to stop them.</Small> : null}
      </View>
      {value !== 'email' && why ? <View testID="notify-why" style={{ marginBottom: space.sm }}><Say tone="warn">{why}</Say></View> : null}
      {!msg?.ok ? <View testID="notify-now"><Small>{nowWords(state)}</Small></View> : null}
      <Line m={msg} />
    </Section>
  );
}
