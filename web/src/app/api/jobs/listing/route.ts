import { NextResponse } from 'next/server';
import { runListingWorkerNow, workerToken } from '@/server/listing-worker';
import { runCarDetailsNow } from '@/server/car-details';
import { kickDriveImportIfDue } from '@/server/drive-import';
import { runSiteCutoutsNow } from '@/server/site-cutouts';
import { runCoverNamesNow } from '@/server/cover-names';
import { coverPartnerPlates } from '@/server/plates';
import { runPhotoShrinkNow } from '@/server/photo-shrink';
import { runPhotoMetaNow } from '@/server/photo-meta';
import { onRequestError } from '@/instrumentation';

// The listing worker's door (docs/blueprint/09-listing-pipeline.md section 5.1). Called by the server's minute tick
// (scripts/vps-server.mjs, every five minutes; the Worker's cron is retired) with the bearer token derived from
// LINK_SIGNING_KEY; any other caller gets 403. Runs due jobs for up to about 25 seconds and answers
// what it did (no content of the jobs).
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const want = await workerToken();
  const got = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  let d = want.length ^ got.length;
  for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ (got.charCodeAt(i) || 0);
  if (d !== 0) return new NextResponse('Forbidden', { status: 403 });
  try {
    const s = await runListingWorkerNow({ maxJobs: 16, deadlineMs: 25_000 });
    // then the car details that come later (0082): a VIN decoded again, the colour from a cover photo
    const c = await runCarDetailsNow({ vins: 3, colours: 2 }).catch((e) => ({ decoded: 0, filled: 0, colours: 0, errors: [String(e).slice(0, 200)] }));
    // and a Google Drive photo import with work to do (0760) is started in its own request
    await kickDriveImportIfDue().catch(() => false);
    // r48 O (3080): the cutouts of real cars for the decorative sections and the home hero (a couple a run, made once)
    const k = await runSiteCutoutsNow({ max: 2, deadlineMs: 15_000 }).catch((e) => ({ made: 0, failed: 0, skipped: undefined, errors: [String(e).slice(0, 200)] }));
    // REQ-446 (6120): the existing covers drawn again with their model's name behind the car (a couple a run)
    const cn = await runCoverNamesNow({ max: 2, deadlineMs: 15_000 }).catch((e) => ({ checked: 0, redrawn: 0, failed: 0, errors: [String(e).slice(0, 200)] }));
    // REQ-1393: the plates on new partner photos still waiting
    const pl = await coverPartnerPlates(45_000).catch((e) => ({ checked: 0, covered: 0, waiting: 0, errors: [String(e).slice(0, 200)] }));
    // REQ-367 (5813): a few listing originals kept as 2000 px WebP (sharp on our server)
    const sh = await runPhotoShrinkNow({ max: 4, deadlineMs: 10_000 }).catch((e) => ({ shrunk: 0, failed: 0, saved_bytes: 0, skipped: undefined, errors: [String(e).slice(0, 200)] }));
    // REQ (photo metadata): the stored photos and cutouts not stamped yet get their own title, description and keywords
    const pm = await runPhotoMetaNow({ max: 25, deadlineMs: 10_000 }).catch((e) => ({ stamped: 0, skipped: 0, failed: 0, errors: [String(e).slice(0, 200)] }));
    return NextResponse.json({ ok: true, claimed: s.claimed, succeeded: s.succeeded, failed: s.failed, held: s.held, due: s.due, errors: [...s.errors, ...c.errors, ...k.errors, ...cn.errors, ...sh.errors, ...('errors' in pl ? pl.errors : []), ...pm.errors].slice(0, 5),
      details: { decoded: c.decoded, filled: c.filled, colours: c.colours }, cutouts: { made: k.made, failed: k.failed, skipped: k.skipped ?? null },
      covers: { checked: cn.checked, redrawn: cn.redrawn, failed: cn.failed },
      partner_plates: { checked: pl.checked, covered: pl.covered, waiting: pl.waiting },
      metadata: { stamped: pm.stamped, skipped: pm.skipped, failed: pm.failed },
      shrink: { shrunk: sh.shrunk, failed: sh.failed, saved_bytes: sh.saved_bytes, skipped: sh.skipped ?? null } });
  } catch (e) {
    // REQ-144 (5370): a failed run (a claim that timed out, a provider missing) is kept with the server's errors (site_errors);
    // it was only in the HTTP answer, so a stalled render queue left no trace (the message only, 300 characters, no stack)
    await onRequestError({ message: (e instanceof Error ? e.message : String(e)).slice(0, 300) }, { path: '/api/jobs/listing', method: 'POST', headers: {} }, { routeType: 'route', routePath: '/api/jobs/listing' });
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message.slice(0, 300) : 'failed' }, { status: 500 });
  }
}
