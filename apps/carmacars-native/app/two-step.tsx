import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp, useAct } from '@/app-state';
import { AUTH } from '@/logic/auth/shared-auth';
import { color, space, type } from '@/theme';
import { Appear, Button, Field, H1, Notice, Screen } from '@/ui/kit';
import { useAfterSignIn } from '@/ui/auth/after';
import { InlineLink } from '@/ui/auth/parts';

// /two-step, as the website (REQ-844): the 6-digit code of the authenticator app; the session that comes back carries
// the second factor. An account with no app set up goes to the setup first, as the site sends it.
export default function TwoStep() {
  const { api, signedIn, signOut } = useApp();
  const router = useRouter();
  const after = useAfterSignIn();
  const { busy, error, act } = useAct();
  const [code, setCode] = useState('');
  useEffect(() => {
    let live = true;
    void api.call('auth.twoStepReady').then((r) => { if (live && r.ok && !r.data.ready) router.replace('/auth/two-step-setup' as never); });
    return () => { live = false; };
  }, [api, router]);
  const go = async () => {
    const r = await act('code', () => api.call('auth.twoStep', { body: { code } }));
    if (r.ok) after(await signedIn(r.data));
  };
  return (
    <Screen testID="two-step">
      <Appear>
        <H1>{AUTH.twoStepTitle}</H1>
        <Text style={[type.body, { color: color.muted, marginBottom: space.lg }]}>{AUTH.twoStepLead}</Text>
        <Field label={AUTH.twoStepCode} value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={7} returnKeyType="go" onSubmitEditing={() => void go()} autoFocus testID="totp-code" />
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Button label={busy ? AUTH.checking : AUTH.continue} onPress={() => void go()} busy={!!busy} testID="totp-submit" />
        <Text style={[type.small, { marginVertical: space.md }]}><InlineLink label={AUTH.twoStepLost} to="/two-step/setup" /></Text>
        <Button label="Sign out" variant="ghost" onPress={() => { void signOut().then(() => router.replace('/')); }} />
      </Appear>
    </Screen>
  );
}
