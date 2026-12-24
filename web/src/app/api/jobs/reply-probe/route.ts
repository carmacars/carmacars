import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runReplyProbe } from '@/server/reply-channels';

// REQ-1173 (7220): the daily live check of the reply channels, from the five-minute tick when the database says it is due.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const r = await runReplyProbe();
  return NextResponse.json({ recorded: r.recorded, failed: r.results.filter((x) => !x.ok).length });
}
