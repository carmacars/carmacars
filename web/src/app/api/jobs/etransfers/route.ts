import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runEtransferJudge } from '@/server/etransfer-judge';

// REQ-1468 (7867): the website AI looks at the e-Transfers the code could not place, from the five-minute tick when
// public.server_jobs_due says "etransfers". The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.json(await runEtransferJudge());
}
