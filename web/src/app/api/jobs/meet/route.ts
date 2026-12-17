import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runAdminCalendar, runMeetJob } from '@/server/meet/google';

// Interview calls on Google Meet (migration 2303), from the Worker's five-minute tick while a call waits for its event
// (public.server_jobs_due, "meet").
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const meet = await runMeetJob();
  // REQ-564: every calendar event on the company calendar too (never fails the interview calls)
  const calendar = await runAdminCalendar().catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }));
  return NextResponse.json({ ...meet, calendar });
}
