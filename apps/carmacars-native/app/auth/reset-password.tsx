import { Text } from 'react-native';
import { Stack } from 'expo-router';
import { AUTH } from '@/logic/auth/shared-auth';
import { space, type } from '@/theme';
import { Appear, H1, Screen } from '@/ui/kit';
import { InlineLink, ResetForm } from '@/ui/auth/parts';

// /reset-password (REQ-844): the site's form sends the link; the email's link opens the app's own screens
// (/auth/callback, then /auth/update-password).
export default function ResetPassword() {
  return (
    <Screen testID="reset-password">
      <Stack.Screen options={{ title: AUTH.resetTitle }} />
      <Appear>
        <H1>{AUTH.resetTitle}</H1>
        <ResetForm />
        <Text style={[type.small, { marginTop: space.md }]}><InlineLink label={AUTH.backToSignIn} to="/sign-in" /></Text>
      </Appear>
    </Screen>
  );
}
