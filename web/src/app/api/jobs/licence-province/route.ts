import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { runLicenceProvince } from '@/server/licence-province';

// REQ-1527 (8028): from the five-minute tick. Asks Verifik about the driver's licences that are due. The jobs' bearer token only.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  try { return NextResponse.json(await runLicenceProvince()); }
  // the name only: a message could hold what was sent
  catch (e) { console.error('licence province job', e instanceof Error ? e.name : 'error'); return NextResponse.json({ ok: false }, { status: 500 }); }
}
