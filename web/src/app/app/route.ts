import { localRedirect } from '@/lib/http/local-redirect';

// Where the installed app opens (the manifest's start_url, migration 0300): the search first (queue 242: "the first screen
// after the launch screen is the search"), for everyone. A signed-in renter reaches their trips from the header's Account
// link; the portal chooser is no longer the first screen.
export const dynamic = 'force-dynamic';

export async function GET() {
  return localRedirect('/', 302);
}
