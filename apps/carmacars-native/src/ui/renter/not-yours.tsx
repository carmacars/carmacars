import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'expo-router';
import { useApp, type Loaded } from '@/app-state';
import { Button, Empty, Failed, Screen } from '@/ui/kit';

/** REQ-1313: a page of a booking that did not open. Not in this account (the site's not-found page of a booking, in the same
 *  words for a number that does not exist and one of another account): sign in with the other one, straight back to this page. */
export function TripFailed({ v, message }: { v: Loaded<unknown>; message: string }) {
  const { me, signOut } = useApp();
  const router = useRouter();
  const path = usePathname();
  const signIn = () => router.push('/sign-in' as never);
  // back from signing in: this page is read as the person who is signed in now
  const who = me?.user.id; const was = useRef(who);
  useEffect(() => { if (who && who !== was.current) v.reload(); was.current = who; }, [who]); // eslint-disable-line react-hooks/exhaustive-deps
  if (v.code === 'auth') return <Screen grouped testID="booking-sign-in"><Empty title="Sign in to see this booking" icon="user" action={<Button label="Sign in" onPress={signIn} />} /></Screen>;
  if (v.code !== 'not_found') return <Failed message={v.error ?? message} onRetry={v.reload} />;
  return (
    <Screen grouped testID="booking-not-found">
      <Empty icon="search" title="We could not find this booking in your account"
        body={`${me?.user.email ? `You are signed in as ${me.user.email}. ` : ''}If the link came to another email address, sign in with that one.`}
        action={<>
          <Button label="Sign in with another account" testID="other-account-signin" onPress={() => void signOut().then(() => { router.push(path as never); signIn(); })} />
          <Button label="Your trips" variant="outline" onPress={() => router.navigate('/trips' as never)} />
        </>} />
    </Screen>
  );
}
