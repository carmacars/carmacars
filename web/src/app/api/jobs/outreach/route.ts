import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runOutreach } from '@/server/outreach-check';

// REQ-1562 (8015): outreach. Reads the pages that wait for a check, then queues a letter where its kind is switched on. Answers counts only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json(await runOutreach());
}
