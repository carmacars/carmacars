import { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useAct } from '@/app-state';
import { AUTH, CHOOSE_PORTAL } from '@/logic/auth/shared-auth';
import { Appear, Button, H1, Notice, Screen } from '@/ui/kit';
import { useAfterSignIn } from '@/ui/auth/after';
import { PasswordField, ResetForm } from '@/ui/auth/parts';

// /update-password (REQ-844): reached from the password and invitation emails through /auth/callback, which signed this
// phone in for this step (the local stand-in's links carry ?token=). The site's updatePassword saves it; a link that no
// longer works offers a new one in one step, as on the website.
export default function UpdatePassword() {
  const { api, reloadMe } = useApp();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const after = useAfterSignIn();
  const { busy, error, fieldErrors, act } = useAct();
  const [password, setPassword] = useState('');
  const [expired, setExpired] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = async () => {
    const r = await act('save', () => api.call('auth.password', { body: { password, token: token || undefined } }));
    if (r.ok) { await reloadMe(); setSaved(true); } else if (r.code === 'expired') setExpired(r.message);
  };
  return (
    <Screen testID="update-password">
      <Stack.Screen options={{ title: AUTH.newPasswordTitle }} />
      <Appear>
        <H1>{AUTH.newPasswordTitle}</H1>
        {saved ? (
          <View>
            <Notice tone="ok" title={CHOOSE_PORTAL.passwordSaved}>{CHOOSE_PORTAL.passwordSavedBody}</Notice>
            <Button label={AUTH.continue} onPress={() => void reloadMe().then((me) => after(me, { password: true }))} testID="np-continue" />
          </View>
        ) : expired ? (
          <View>
            <Notice tone="bad">{expired}</Notice>
            <ResetForm label={AUTH.sendNewLink} />
          </View>
        ) : (
          <View>
            {error && !Object.keys(fieldErrors).length ? <Notice tone="bad">{error}</Notice> : null}
            <PasswordField label={AUTH.newPassword} value={password} onChangeText={setPassword} error={fieldErrors.password} help={AUTH.passwordHint} autoComplete="new-password" textContentType="newPassword" returnKeyType="done" onSubmitEditing={() => void save()} autoFocus testID="np-pass" />
            <Button label={busy ? AUTH.saving : AUTH.savePassword} onPress={() => void save()} busy={!!busy} testID="np-save" />
          </View>
        )}
      </Appear>
    </Screen>
  );
}
