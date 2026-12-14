import { NextResponse, type NextRequest } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { portalAddress } from '@/server/referral/portal';
import { siteUrl } from '@/lib/site';

// REQ-473 (7021): the link of the partner_email_confirm email. The token (used once, 3 days) makes the new email the
// partner's, then their page opens with "Your new email is confirmed". An old or used link goes to the expired-link page.
export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get('t') ?? '';
  const r = UUID.test(t) ? ((await rpc('server_partner_email_confirm' as never, { p_token: t } as never, { role: 'service_role' }).catch(() => null)) as unknown as { partner: string; portal_version: number } | null) : null;
  if (!r) return NextResponse.redirect(`${siteUrl()}/link-expired`, { headers: { 'cache-control': 'private, no-store' } });
  return NextResponse.redirect(`${await portalAddress(r.partner, r.portal_version)}?email=confirmed`, { headers: { 'cache-control': 'private, no-store' } });
}
