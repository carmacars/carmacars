import { NextResponse } from 'next/server';

// Apple's pass web service (queue 240): the phone's error log. Kept out of the database; the lines go to the server log.
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { logs?: unknown } | null;
  if (Array.isArray(b?.logs)) console.warn('wallet apple log', JSON.stringify(b.logs).slice(0, 1000));
  return new NextResponse(null, { status: 200 });
}
