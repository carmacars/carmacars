import { useRouter } from 'expo-router';
import type { Me } from '@/shared';
import { portalsFor } from '@/logic/auth/shared-auth';

/** Where the app goes once someone is signed in (as the site's afterSignIn): the two-step code when the account needs it,
 *  Choose a portal for an account with several, else back to where they were (or home). */
export function useAfterSignIn() {
  const router = useRouter();
  return (me: Me | null, o: { password?: boolean } = {}) => {
    if (me?.needs_two_step) { router.replace('/two-step'); return; }
    if (me && portalsFor(me.roles).length > 1) { router.replace(`/auth/choose-portal${o.password ? '?password=1' : ''}` as never); return; }
    if (router.canGoBack()) router.back(); else router.replace('/');
  };
}
