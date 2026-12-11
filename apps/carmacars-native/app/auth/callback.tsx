import { useEffect, useRef } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { Busy, Screen } from '@/ui/kit';
import { useAfterSignIn } from '@/ui/auth/after';

// An email link of the site opened in the app (REQ-844): /auth/callback?token_hash=&type=. The same token flow as the
// website's /auth/callback: the link becomes this phone's session (auth.link), then a password link goes on to choose
// the password and a confirmation signs the person in. A link used or older than 24 hours lands on This link has expired.
const TYPES = ['invite', 'recovery', 'email', 'signup', 'magiclink'] as const;
type LinkType = (typeof TYPES)[number];

export default function Callback() {
  const { api, signedIn } = useApp();
  const router = useRouter();
  const after = useAfterSignIn();
  const q = useLocalSearchParams<{ token_hash?: string; type?: string }>();
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const type = TYPES.find((t) => t === q.type) as LinkType | undefined;
    const kind = q.type === 'signup' || q.type === 'email' ? 'confirm' : q.type === 'invite' ? 'invite' : 'password';
    void (async () => {
      const r = type && q.token_hash ? await api.call('auth.link', { body: { token_hash: q.token_hash, type } }) : null;
      if (!r?.ok) { router.replace(`/auth/link-expired?kind=${kind}` as never); return; }
      const me = await signedIn(r.data.session);
      if (r.data.next === 'password') router.replace('/auth/update-password' as never); else after(me);
    })();
  }, [api, signedIn, router, after, q.token_hash, q.type]);
  return (
    <Screen testID="auth-callback">
      <Stack.Screen options={{ title: '' }} />
      <Busy label="Signing in" />
    </Screen>
  );
}
