import 'server-only';
import { siteUrl } from '@/lib/site';

// REQ-863 (migration 6372): after the database moved an account's sign-in email (ops_do account_email_change), the sign-in
// service takes the same address (same auth user, nothing re-created) and the account gets a set-password link there.
// One module for the Admin button and the connector tool. Safe to repeat: the database answers again with the user.
export interface SignInEmailChange { user_id?: string | null; email?: string | null; changed?: boolean; relinked?: boolean }
export async function applySignInEmail(x: SignInEmailChange | undefined): Promise<{ signin: string; link_sent: boolean }> {
  if (!x?.user_id || !x.email) return { signin: 'none', link_sent: false };
  // relinked: the owner already signs in on this address (an empty second account took over the records): nothing to set or send
  if (x.relinked) return { signin: 'relinked: already signs in on this address', link_sent: false };
  const { auth } = await import('@/lib/auth');
  const a = await auth();
  const s = a.adminSetEmail ? await a.adminSetEmail(x.user_id, x.email) : { ok: true as const, none: true };
  if (!s.ok) return { signin: `not updated: ${s.message}. Run it again to finish.`, link_sent: false };
  if ('none' in s && s.none) return { signin: 'none: this account has no sign-in yet', link_sent: false };
  await a.requestPasswordReset(x.email, `${siteUrl()}/update-password`);
  return { signin: 'updated', link_sent: true };
}
