import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { recheckPartnerPhotos, runDuePartnerCrm, shrinkStoredPartnerPhotos } from '@/server/partner-crm';
import { runDuePartnerSites } from '@/server/partner-sites';

// The partner CRM links (migration 0147), from the Worker's five-minute cron tick when the database says one is due
// (public.server_jobs_due, "crm": every 15 minutes, and soon after a change to a car, a rate, a photo or a booking).
// The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  // the partner websites (migration 5702): cars and photos from a partner's own site, once a day each
  const crm = await runDuePartnerCrm();
  const sites = await runDuePartnerSites().catch((e) => [{ name: 'sites', ok: false, error: String(e).slice(0, 300) }]);
  // REQ-1076: the photos stored before copies were shrunk, three per run until none is over the size
  const photos = await shrinkStoredPartnerPhotos().catch((e) => ({ shrunk: 0, kept: 0, failed: 1, skipped: String(e).slice(0, 200) }));
  // REQ-1150: the partner photo re-sync: a stored photo whose file is gone is dropped (copied again from their site)
  const recheck = await recheckPartnerPhotos().catch((e) => ({ checked: 0, dropped: 0, error: String(e).slice(0, 200) }));
  return NextResponse.json({ crm, sites, photos, recheck });
}
