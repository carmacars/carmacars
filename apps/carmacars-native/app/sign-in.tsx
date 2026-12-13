import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useApp, useAct } from '@/app-state';
import { passkeysSupported, usePasskey } from '@/native';
import { AUTH } from '@/logic/auth/shared-auth';
import { space, type } from '@/theme';
import { Appear, Button, Field, Line, Notice, PortalHero, Row, Screen } from '@/ui/kit';
import { useAfterSignIn } from '@/ui/auth/after';
import { AuthTabs, InlineLink, LinkLine, PasswordField, ResendConfirm } from '@/ui/auth/parts';
import { PhoneForm } from '@/ui/auth/phone-form';

// /sign-in, as the website draws it at 375 px (REQ-844): the heading, the staff lock notice, the Sign in / Create account
// tabs, then email and password or the phone number and a texted code, whichever this phone used last or the one that works
// while email or texts are held. The app adds the phone's passkey. Staff who need two-step sign-in go on to the code.
// The site's "Continue with Google" is not offered: Apple then asks for Sign in with Apple too (App Review 4.8).
export default function SignIn() {
  const { api, signedIn, config } = useApp();
  const q = useLocalSearchParams<{ locked?: string; method?: string; error?: string }>();
  const after = useAfterSignIn();
  const { busy, error, fieldErrors, act, setError } = useAct();
  const [held, setHeld] = useState<'capped' | 'no_codes' | null>(null);
  const [chosen, setChosen] = useState<'email' | 'phone' | null>(q.method === 'phone' || q.method === 'email' ? q.method : null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const minAge = String(config?.rules.min_age ?? 21);

  // 0212 and 3410: while email is held the phone opens first; while texted codes fail the password form stays first
  useEffect(() => {
    let live = true;
    void api.call('auth.status').then((r) => { if (live && r.ok) setHeld(r.data.sms_ok === false ? 'no_codes' : r.data.capped && r.data.phone_signin ? 'capped' : null); });
    return () => { live = false; };
  }, [api]);
  const method = chosen ?? (held === 'capped' ? 'phone' : 'email');
  const use = (m: 'email' | 'phone') => { setChosen(m); setError(null); setCode(null); };

  const withEmail = async () => {
    setCode(null);
    const r = await act('email', () => api.call('auth.signIn', { body: { email, password } }));
    if (!r.ok) { setCode(r.code); return; }
    after(await signedIn(r.data));
  };
  const withPasskey = async () => {
    setError(null);
    const o = await act('passkey', () => api.call('auth.passkeyOptions'));
    if (!o.ok) return;
    const a = await usePasskey(o.data);
    if (!a.ok) { if (a.reason !== 'cancelled') setError(a.reason === 'none' ? 'There is no CarmaCars passkey on this phone yet. Sign in another way, then add one in Profile.' : 'The passkey did not work. Sign in another way.'); return; }
    const r = await act('passkey', () => api.call('auth.passkeyVerify', { body: { challenge_id: o.data.challenge_id, credential: a.credential } }));
    if (r.ok) after(await signedIn(r.data));
  };

  return (
    <Screen testID="sign-in">
      <PortalHero mark kicker={config?.brand ?? 'CarmaCars'} title={AUTH.signIn} lead={AUTH.promise} testID="signin-hero" />
      <Appear>
        {q.locked === 'inactivity' ? <Notice tone="warn" title={AUTH.lockedTitle}>{AUTH.locked}</Notice> : null}
        <AuthTabs current="in" />
      </Appear>
      <Appear delay={60}>
        {method === 'phone' ? (
          <View>
            {held === 'capped' ? <Notice>{AUTH.emailHeld}</Notice> : null}
            {held === 'no_codes' ? <Notice tone="warn"><Text style={type.body}>{AUTH.codesDown} <InlineLink label={AUTH.codesDownLink} onPress={() => use('email')} /> {AUTH.codesDownEnd}</Text></Notice> : null}
            <PhoneForm minAge={minAge} onUseEmail={() => use('email')} onSignedIn={async (me) => after(me)} />
          </View>
        ) : (
          <View testID="email-signin">
            {held === 'no_codes' ? <Notice>{AUTH.passwordFirst}</Notice> : null}
            {q.error === 'link' && !error ? <Notice tone="bad"><Text style={type.body}>{AUTH.linkError} <InlineLink label={AUTH.linkErrorLink} to="/reset-password" />.</Text></Notice> : null}
            {code === 'unconfirmed'
              ? <Notice tone="bad" title={AUTH.unconfirmedTitle}>{AUTH.unconfirmed}</Notice>
              : error && !Object.keys(fieldErrors).length ? <Notice tone="bad">{error}</Notice> : null}
            {code === 'credentials' ? <Text style={[type.small, { marginBottom: space.md }]} testID="signin-hint">{AUTH.credentialsHint} <InlineLink label={AUTH.credentialsLink} to="/reset-password" /> {AUTH.credentialsEnd}</Text> : null}
            {code === 'unconfirmed' ? <ResendConfirm email={email} withField={false} /> : null}
            <Field label={AUTH.email} value={email} onChangeText={setEmail} error={fieldErrors.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" returnKeyType="next" testID="email" />
            <PasswordField label={AUTH.password} value={password} onChangeText={setPassword} error={fieldErrors.password} autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={() => void withEmail()} testID="password" />
            <Button label={busy === 'email' ? AUTH.signingIn : AUTH.signIn} onPress={() => void withEmail()} busy={busy === 'email'} testID="submit" />
            <Row style={{ flexWrap: 'wrap', gap: space.lg, marginBottom: space.sm }}>
              <LinkLine style={type.small} label={AUTH.forgot} to="/reset-password" />
              <LinkLine style={type.small} label={AUTH.usePhone} onPress={() => use('phone')} testID="use-phone" />
            </Row>
          </View>
        )}
        {passkeysSupported() ? (
          <View style={{ marginTop: space.md }}>
            <Line />
            <Button label="Sign in with a passkey" variant="dark" onPress={() => void withPasskey()} busy={busy === 'passkey'} testID="passkey" />
          </View>
        ) : null}
        <Text style={[type.small, { marginTop: space.md }]}>{AUTH.noAccount} <InlineLink label={AUTH.noAccountLink} to="/cars" />.</Text>
      </Appear>
    </Screen>
  );
}
