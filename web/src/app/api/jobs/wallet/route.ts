import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runWalletJob } from '@/server/wallet-push';

// The wallet job (queue 240): the stamp cards whose stamps changed are pushed to Apple Wallet and updated in Google Wallet.
// Hourly, from the cron tick (src/lib/platform/cron-plan.ts); it does nothing until a wallet is set up.
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  try { return NextResponse.json(await runWalletJob()); }
  catch (e) { console.error('wallet job', e); return NextResponse.json({ ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }, { status: 500 }); }
}
