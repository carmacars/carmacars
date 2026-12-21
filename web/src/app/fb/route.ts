import { localRedirect } from '@/lib/http/local-redirect';

// REQ-107: the quick page for Facebook Marketplace. /fb opens the Marketplace kit (Admin > Marketing > Marketplace): each car's
// ready-to-post listing, photos and caption to copy. Staff who are not signed in meet the sign-in first.
export const dynamic = 'force-dynamic';
export function GET() {
  return localRedirect('/admin/marketing/marketplace', 307, { 'x-robots-tag': 'noindex', 'cache-control': 'no-store' });
}
