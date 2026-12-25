'use client';
import { usePathname } from 'next/navigation';
import { signOut } from '@/server/actions/auth';

// REQ-1313: the link in an offer email opened while signed in as someone else: sign out, then straight back to this page.
export function OtherAccount() {
  const path = usePathname();
  return <form action={signOut}><input type="hidden" name="next" value={path} /><button className="btn btn--primary" type="submit" data-testid="other-account-signin">Sign in with another account</button></form>;
}
