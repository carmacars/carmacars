import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runTicketIntake } from '@/server/ticket-intake';

// REQ-1552 (8034): tickets and notices that came by email or from a renter's return, read from the five-minute tick when the
// database says one waits (public.server_jobs_due, "notices"). The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json(await runTicketIntake());
}
