import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runPaymentPageCheck } from '@/server/payment-page';

// REQ-1408 (7777): the daily check of the payment pages, from the five-minute tick when the database says it is due.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const r = await runPaymentPageCheck();
  return NextResponse.json({ ok: r.changed.length + r.unread.length === 0, changed: r.changed.length, unread: r.unread.length });
}
