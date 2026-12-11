import { NextResponse } from 'next/server';
import { assertAdmin } from '@/server/admin/data';
import { foreignOrigin } from '@/lib/security/same-origin';
import { studioFill } from '@/server/gemini-studio';

// REQ-743: queue the missing views of the next cars (the fleet's most wanted first). Nothing is paid: they wait for the studio.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H });
  let admin: { id: string };
  try { admin = await assertAdmin(); } catch (e) { return NextResponse.json({ ok: false, message: e instanceof Error ? e.message : 'Not permitted.' }, { status: 403, headers: H }); }
  const body = (await req.json().catch(() => null)) as { cars?: unknown } | null;
  const cars = Math.min(Math.max(Number(body?.cars) || 3, 1), 20);
  try { return NextResponse.json({ ok: true, ...(await studioFill(admin.id, cars)) }, { headers: H }); }
  catch (e) { return NextResponse.json({ ok: false, message: e instanceof Error ? e.message : 'Could not queue the cars.' }, { status: 500, headers: H }); }
}
