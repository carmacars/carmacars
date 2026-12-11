import { useState } from 'react';
import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useAct } from '@/app-state';
import { CAREER } from '@/logic/auth/shared-auth';
import { space, type } from '@/theme';
import { Appear, Button, H1, Notice, Screen } from '@/ui/kit';
import { InlineLink } from '@/ui/auth/parts';

// /careers/book/[token]/confirm, as the website (REQ-844): the link of the email a remote role's candidate gets 24 hours
// before the call. One press confirms (a button, never the link itself, so a mail scanner confirms nothing).
export default function ConfirmCall() {
  const { api } = useApp();
  const { token = '', seq } = useLocalSearchParams<{ token: string; seq?: string }>();
  const { busy, error, act } = useAct();
  const [done, setDone] = useState(false);
  const go = async () => {
    const r = await act('confirm', () => api.call('careers.confirm', { params: { token }, body: { seq: /^\d{1,6}$/.test(seq ?? '') ? Number(seq) : undefined } }));
    if (r.ok) setDone(true);
  };
  return (
    <Screen testID="careers-confirm">
      <Stack.Screen options={{ title: CAREER.confirmTitle }} />
      <Appear>
        <H1>{CAREER.confirmTitle}</H1>
        {done ? <Appear><Notice tone="ok">{CAREER.confirmed}</Notice></Appear> : (
          <>
            <Text style={[type.body, { marginBottom: space.md }]}>{CAREER.confirmBody}</Text>
            <Button label={busy ? CAREER.confirming : CAREER.confirm} onPress={() => void go()} busy={!!busy} testID="confirm-call" />
            {error ? <Notice tone="bad">{error}</Notice> : null}
          </>
        )}
        <Text style={[type.small, { marginTop: space.md }]}><InlineLink label={CAREER.seeOrChange} to={`/careers/book/${token}`} /></Text>
      </Appear>
    </Screen>
  );
}
