import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runIdReview } from '@/server/id-review';

// REQ-1282 (7401): the renters' IDs waiting for a decision, from the five-minute tick when the database says one is due.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json({ decided: await runIdReview() });
}
