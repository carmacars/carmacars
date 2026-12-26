import { NextResponse } from 'next/server';
import { createRemoteJWKSet } from 'jose';
import { rpc } from '@/lib/db/repo';
import { COUNTS_ISSUER, countsAllowed } from '@/features/counts-feed/verify';

// The site's two counts for the signed reader (REQ-1464, migration 7860): people on the site now and requests made today.
// Numbers only, never a name, a car or a price.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
const keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', COUNTS_ISSUER), { timeoutDuration: 3000 });

export async function GET(req: Request) {
  if (!(await countsAllowed(req.headers.get('authorization'), keys))) return NextResponse.json({ error: 'Not allowed' }, { status: 401, headers: H });
  try {
    return NextResponse.json(await rpc('business_counts', {}, { role: 'service_role' }), { headers: H });
  } catch (e) {
    console.error('counts feed', e);
    return NextResponse.json({ error: 'The counts could not be read' }, { status: 503, headers: H });
  }
}
