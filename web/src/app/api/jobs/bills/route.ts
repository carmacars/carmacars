import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runBillPay } from '@/server/bill-pay';
import { runCityPay } from '@/server/city-pay';

// REQ-1554 (8004): our 407 ETR bill, and REQ-1552 (8033): city tickets by mailed cheque, from the five-minute tick when the database says one is ready or on its way
// (public.server_jobs_due, "bills"). The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  // one that breaks never stops the other; the log and the answer carry no figure and no name
  const [bill, city] = await Promise.allSettled([runBillPay(), runCityPay()]);
  for (const r of [bill, city]) if (r.status === 'rejected') console.error('bills job:', r.reason instanceof Error ? r.reason.message : 'failed');
  return NextResponse.json({ bill: bill.status === 'fulfilled' ? bill.value : null, city: city.status === 'fulfilled' ? city.value : null }, { status: bill.status === 'fulfilled' && city.status === 'fulfilled' ? 200 : 500 });
}
