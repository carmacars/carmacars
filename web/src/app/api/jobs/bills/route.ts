import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runBillPay } from '@/server/bill-pay';

// REQ-1554 (8004): our 407 ETR bill, from the five-minute tick when the database says one is ready or on its way
// (public.server_jobs_due, "bills"). The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json(await runBillPay());
}
