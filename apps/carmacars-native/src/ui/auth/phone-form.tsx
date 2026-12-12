import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useApp, useAct } from '@/app-state';
import type { Me } from '@/shared';
import { AUTH, type Channel } from '@/logic/auth/shared-auth';
import { space, type } from '@/theme';
import { Button, Field, Notice, Row, Small } from '@/ui/kit';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { AgreeBox, ChannelChoice, InlineLink } from './parts';

// Sign-in and sign-up by phone (0091), as the site's PhoneSignInForm: the number, then the 6-digit code from the text
// (filled in from the message on the phone, sent by itself once all 6 digits are there), then the name for a new account.
// Signing up also asks the name first, the terms and how we reach the person (0096). The site's own routes check it all.
const RESEND_SECONDS = 60;
const digits = (v: string) => v.replace(/\D/g, '');

export function PhoneForm({ signUp, minAge, onUseEmail, onSignedIn }: { signUp?: boolean; minAge: string; onUseEmail: () => void; onSignedIn: (me: Me | null) => Promise<void> }) {
  const { api, signedIn, reloadMe } = useApp();
  const bot = useBotCheck();
  const { busy, error, fieldErrors, act, setError } = useAct();
  const [step, setStep] = useState<'phone' | 'code' | 'name'>('phone');
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<{ phone: string; display: string } | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [channel, setChannel] = useState<Channel>('text');
  const [local, setLocal] = useState<{ field: string; message: string } | null>(null);
  const [left, setLeft] = useState(0);
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft((n) => n - 1), 1000); return () => clearTimeout(t); }, [left]);

  const ask = async () => {
    setLocal(null);
    if (signUp && name.trim().length < 2) { setLocal({ field: 'name', message: AUTH.enterName }); return; }
    if (signUp && !agree) { setLocal({ field: 'agree', message: AUTH.tickAgree }); return; }
    const token = await bot.ask();
    if (token === null) { setError(BOT_CHECK_FAILED); return; }
    const r = await act('send', () => api.call('auth.phoneStart', { body: { phone, turnstile: token || undefined } }));
    if (r.ok) { setSentTo(r.data); setCode(''); setStep('code'); setLeft(RESEND_SECONDS); }
  };
  const check = async (value = code) => {
    setLocal(null);
    if (!sentTo || busy) return;
    if (digits(value).length !== 6) { setLocal({ field: 'code', message: AUTH.enterDigits }); return; }
    const r = await act('code', () => api.call('auth.phoneVerify', { body: { phone: sentTo.phone, code: value, name: signUp ? name.trim() : undefined } }));
    if (!r.ok) return;
    if (signUp) { await api.adopt(r.data); await api.call('auth.channel', { body: { channel } }); }
    // a new account without a name on file: its name, once
    const me = await signedIn(r.data);
    if (r.data.needs_name) { setStep('name'); return; }
    await onSignedIn(me);
  };
  const saveName = async () => {
    const r = await act('name', () => api.call('me.name', { body: { name } }));
    if (r.ok) await onSignedIn(await reloadMe());
  };
  const err = (f: string) => (local?.field === f ? local.message : fieldErrors[f]);
  const general = error && !Object.keys(fieldErrors).length ? error : null;

  return (
    <View testID="phone-signin">
      {bot.sheet}
      {general ? <Notice tone="bad">{general}</Notice> : null}
      {step === 'phone' ? (
        <View>
          {signUp ? <Field label={AUTH.fullName} value={name} onChangeText={setName} error={err('name')} autoCapitalize="words" autoComplete="name" textContentType="name" /> : null}
          <Field label={AUTH.mobile} value={phone} onChangeText={setPhone} error={err('phone')} help={AUTH.mobileHint} placeholder="647 555 1234" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" testID="phone-number" />
          {signUp ? <AgreeBox on={agree} onChange={setAgree} minAge={minAge} error={err('agree')} /> : null}
          {signUp ? <ChannelChoice value={channel} onChange={setChannel} hint={AUTH.channelHint} /> : null}
          <Button label={busy === 'send' ? AUTH.sendingCode : AUTH.textCode} onPress={() => void ask()} busy={busy === 'send'} testID="phone-send" />
          <Small style={{ marginBottom: space.md }}>{AUTH.rates}</Small>
          <Text style={type.small}><InlineLink label={AUTH.useEmail} onPress={onUseEmail} testID="use-email" /></Text>
        </View>
      ) : step === 'code' ? (
        <View>
          <Text accessibilityLiveRegion="polite" style={[type.body, { marginBottom: space.md }]} testID="phone-sent">{AUTH.codeSent} <Text style={{ fontFamily: type.button.fontFamily }}>{sentTo?.display}</Text>.</Text>
          <Field label={AUTH.code} value={code} error={err('code')} help={AUTH.codeHint} autoFocus keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={7} returnKeyType="go"
            onChangeText={(v) => { const c = v.replace(/[^\d\s-]/g, '').slice(0, 7); setCode(c); if (digits(c).length === 6) void check(c); }} onSubmitEditing={() => void check()} testID="phone-code" />
          <Button label={busy === 'code' ? AUTH.checking : signUp ? AUTH.createMine : AUTH.signIn} onPress={() => void check()} busy={busy === 'code'} testID="phone-verify" />
          <Row style={{ flexWrap: 'wrap', gap: space.lg }}>
            <Text style={type.small}>{left > 0 ? <Text style={type.small}>{AUTH.newCodeIn(left)}</Text> : <InlineLink label={AUTH.newCode} onPress={() => void ask()} testID="phone-resend" />}</Text>
            <Text style={type.small}><InlineLink label={AUTH.anotherNumber} onPress={() => { setStep('phone'); setError(null); }} /></Text>
          </Row>
        </View>
      ) : (
        <View>
          <Text accessibilityLiveRegion="polite" style={[type.body, { marginBottom: space.md }]}>{AUTH.askName}</Text>
          <Field label={AUTH.fullName} value={name} onChangeText={setName} error={err('name')} help={AUTH.nameHint} autoFocus autoCapitalize="words" autoComplete="name" textContentType="name" returnKeyType="done" onSubmitEditing={() => void saveName()} testID="phone-name" />
          <Button label={busy === 'name' ? AUTH.saving : AUTH.continue} onPress={() => void saveName()} busy={busy === 'name'} testID="phone-name-save" />
        </View>
      )}
    </View>
  );
}
