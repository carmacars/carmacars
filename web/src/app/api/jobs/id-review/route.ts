import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runIdReview } from '@/server/id-review';
import { sortLeft } from '@/server/handover-sort';

// REQ-1282 (7401): the renters' IDs waiting for a decision, then (REQ-1371, 8039) check-in and check-out photos not sorted yet: from the
// five-minute tick when the database says one is due.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  let sorted = 0;
  const decided = await runIdReview().finally(async () => { sorted = await sortLeft(); });
  return NextResponse.json({ decided, sorted });
}
