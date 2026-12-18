import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runWalletJob } from '@/server/wallet-push';
import { runBookingWalletJob } from '@/server/wallet';
import { runLiveActivityJob } from '@/server/live-activity-push';

// The wallet job: the stamp cards whose stamps changed (queue 240, hourly from the cron tick, src/lib/platform/cron-plan.ts)
// and the booking passes whose booking changed (REQ-351, 5845, when public.server_jobs_due says wallet) are pushed to Apple
// Wallet and updated in Google Wallet. Nothing runs until a wallet is set up. REQ-1191 (7234): the same tick also updates the
// Live Activities that have a push token (every tick while one is live), once the Apple push key is set.
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  try { return NextResponse.json({ cards: await runWalletJob(), bookings: await runBookingWalletJob(50), live: await runLiveActivityJob().catch(() => ({ ok: false })) }); }
  catch (e) { console.error('wallet job', e); return NextResponse.json({ ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }, { status: 500 }); }
}
