import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { assertAdmin } from '@/server/admin/data';
import { signToken } from '@/server/links';
import { driveConsentUrl } from '@/server/drive/google';
import { siteUrl } from '@/lib/site';

// Admin > Self-healing, "Connect Google Drive" (REQ-1410, 7780): an Admin goes to Google's consent screen for the company's
// Google account. The state is signed and bound to this browser.
export const dynamic = 'force-dynamic';
const STATE_COOKIE = 'cc-gdrive';

export async function GET() {
  const back = (q: string) => NextResponse.redirect(`${siteUrl()}/admin/self-healing?drive=${q}`, 303);
  let admin;
  try { admin = await assertAdmin(); } catch { return NextResponse.redirect(`${siteUrl()}/sign-in?next=/admin/self-healing`, 303); }
  const nonce = crypto.randomUUID();
  const url = driveConsentUrl(await signToken('google-drive', { u: admin.id, n: nonce }, 600));
  if (!url) return back('no-keys');
  (await cookies()).set(STATE_COOKIE, nonce, { httpOnly: true, sameSite: 'lax', path: '/api/google/drive', maxAge: 600, secure: siteUrl().startsWith('https:') });
  return NextResponse.redirect(url, 303);
}
