import { NextResponse } from 'next/server';

// REQ-107: the quick page for Facebook Marketplace. /fb opens the Marketplace kit (Admin > Marketing > Marketplace): each car's
// ready-to-post listing, photos and caption to copy. Staff who are not signed in meet the sign-in first.
export const dynamic = 'force-dynamic';
export function GET(req: Request) {
  return NextResponse.redirect(new URL('/admin/marketing/marketplace', req.url), { status: 307, headers: { 'x-robots-tag': 'noindex', 'cache-control': 'no-store' } });
}
