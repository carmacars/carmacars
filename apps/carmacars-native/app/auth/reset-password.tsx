import { Stack } from 'expo-router';
import { AUTH } from '@/logic/auth/shared-auth';
import { space, type } from '@/theme';
import { Appear, Screen } from '@/ui/kit';
import { LinkLine, ResetForm } from '@/ui/auth/parts';

// /reset-password (REQ-844): the site's form sends the link; the email's link opens the app's own screens
// (/auth/callback, then /auth/update-password).
export default function ResetPassword() {
  return (
    <Screen testID="reset-password">
      <Stack.Screen options={{ title: AUTH.resetTitle }} />
      <Appear>
        <ResetForm />
        <LinkLine style={[type.small, { marginTop: space.md }]} label={AUTH.backToSignIn} to="/sign-in" />
      </Appear>
    </Screen>
  );
}
