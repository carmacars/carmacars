import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useAct } from '@/app-state';
import { AUTH } from '@/logic/auth/shared-auth';
import { space, type } from '@/theme';
import { Appear, Button, Field, H1, Notice, Screen } from '@/ui/kit';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { useAfterSignIn } from '@/ui/auth/after';
import { AgreeBox, AuthTabs, InlineLink, PasswordField, Sent } from '@/ui/auth/parts';
import { PhoneForm } from '@/ui/auth/phone-form';

// /create-account, as the website (REQ-844): the tabs, then the name, email, password and the terms, or the phone
// number and a texted code. The site's own sign-up runs it (the bot check, a record already on file, the confirmation
// email); the answer is the same "Check your email" box.
export default function CreateAccount() {
  const { api, config, signedIn } = useApp();
  const q = useLocalSearchParams<{ method?: string }>();
  const after = useAfterSignIn();
  const bot = useBotCheck();
  const { busy, error, fieldErrors, act, setError } = useAct();
  const [method, setMethod] = useState<'email' | 'phone'>(q.method === 'phone' ? 'phone' : 'email');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agree, setAgree] = useState(false);
  const [done, setDone] = useState<{ email?: string; onRecord?: boolean } | null>(null);
  const minAge = String(config?.rules.min_age ?? 21);

  const create = async () => {
    const token = await bot.ask();
    if (token === null) { setError(BOT_CHECK_FAILED); return; }
    const r = await act('create', () => api.call('auth.signUp', { body: { name, email, password, agree, turnstile: token || undefined } }));
    if (!r.ok) return;
    if (r.data) { setDone(r.data); return; }
    // no confirmation needed (the site went straight to the account): the same password signs in here
    const s = await api.call('auth.signIn', { body: { email, password } });
    if (s.ok) after(await signedIn(s.data));
  };

  return (
    <Screen testID="create-account">
      <Stack.Screen options={{ title: AUTH.createAccount }} />
      {bot.sheet}
      <Appear>
        <H1>{AUTH.createAccount}</H1>
        <AuthTabs current="new" />
      </Appear>
      <Appear delay={60}>
        {done ? <Sent>{done.onRecord ? AUTH.onRecord(done.email) : AUTH.confirmSent(done.email)}</Sent>
          : method === 'phone' ? <PhoneForm signUp minAge={minAge} onUseEmail={() => setMethod('email')} onSignedIn={async (me) => after(me)} />
          : (
            <View>
              {error && !Object.keys(fieldErrors).length ? <Notice tone="bad">{error}</Notice> : null}
              <Field label={AUTH.fullName} value={name} onChangeText={setName} error={fieldErrors.name} autoCapitalize="words" autoComplete="name" textContentType="name" returnKeyType="next" testID="su-name" />
              <Field label={AUTH.email} value={email} onChangeText={setEmail} error={fieldErrors.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" returnKeyType="next" testID="su-email" />
              <PasswordField label={AUTH.password} value={password} onChangeText={setPassword} error={fieldErrors.password} help={AUTH.passwordHint} autoComplete="new-password" textContentType="newPassword" testID="su-pass" />
              <AgreeBox on={agree} onChange={setAgree} minAge={minAge} error={fieldErrors.agree} />
              <Button label={busy === 'create' ? AUTH.creating : AUTH.create} onPress={() => void create()} busy={busy === 'create'} testID="su-submit" />
              <Text style={type.small}><InlineLink label={AUTH.signUpPhone} onPress={() => { setMethod('phone'); setError(null); }} testID="use-phone" /></Text>
            </View>
          )}
        <Text style={[type.small, { marginTop: space.lg }]}>{AUTH.noAccount} <InlineLink label={AUTH.noAccountLink} to="/cars" />.</Text>
      </Appear>
    </Screen>
  );
}
