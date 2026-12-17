import { exchangeCode } from '@/server/reviews/google';
import { googleCallback } from '@/server/google-callback';

// Google's answer to "Connect Google" for reviews (migration 0146); errors come back to the settings screen as a word.
export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return googleCallback(req, { cookie: 'cc-greviews', path: 'reviews', purpose: 'google-reviews', page: '/admin/settings/reviews', param: 'google', op: 'review_google_connect', exchange: (c) => exchangeCode(c) });
}
