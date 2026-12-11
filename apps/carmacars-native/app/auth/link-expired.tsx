import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { AUTH } from '@/logic/auth/shared-auth';
import { color, space, type } from '@/theme';
import { Appear, H1, Screen } from '@/ui/kit';
import { InlineLink, ResendConfirm, ResetForm } from '@/ui/auth/parts';

// /link-expired (REQ-844): an email link used or older than 24 hours. One button sends a new one.
export default function LinkExpired() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const confirm = kind === 'confirm';
  return (
    <Screen testID="link-expired">
      <Stack.Screen options={{ title: AUTH.expiredTitle }} />
      <Appear>
        <H1>{AUTH.expiredTitle}</H1>
        <Text style={[type.body, { color: color.muted, marginBottom: space.lg }]}>{confirm ? AUTH.expiredConfirm : kind === 'invite' ? AUTH.expiredInvite : AUTH.expiredPassword}</Text>
        {confirm ? <ResendConfirm spam /> : <ResetForm label={AUTH.sendNewLink} />}
        <Text style={[type.small, { marginTop: space.md }]}><InlineLink label={AUTH.backToSignIn} to="/sign-in" /></Text>
      </Appear>
    </Screen>
  );
}
