import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runCoverJob } from '@/server/cover-buy';

// REQ-1447 (7820): from the five-minute tick. Buys the RentalCover policy of a paid Protection Plan booking, or leaves a
// person an Admin To do. The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  try { return NextResponse.json(await runCoverJob()); }
  catch (e) { console.error('cover job', e); return NextResponse.json({ ok: false }, { status: 500 }); }
}
