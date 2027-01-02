import { NextResponse } from 'next/server';
import { assertAdmin } from '@/server/admin/data';
import { auth } from '@/lib/auth';
import { foreignOrigin } from '@/lib/security/same-origin';
import { billPaySet } from '@/server/bill-pay';
import { cityPaySet } from '@/server/city-pay';
import { moneyAutoAllow, moneyAutoSet } from '@/server/money-auto-view';

// REQ-1446: the switch (Off, Report only, On) and letting one item over the one-item limit. REQ-1554: the 407 bill switch. REQ-1552: the city ticket switch.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const no = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status, headers: H });

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return no('Not permitted.', 403);
  const user = await assertAdmin().catch(() => null);
  if (!user) return no('Not permitted.', 403);
  const b = (await req.json().catch(() => null)) as { mode?: string; allow?: { kind: string; id: string; reason: string }; bill?: Record<string, unknown>; city?: Record<string, unknown> } | null;
  const aal = (await (await auth()).assurance()) ?? 'aal1';
  try {
    if (b?.mode) await moneyAutoSet(user.id, aal, b.mode);
    else if (b?.bill) await billPaySet(user.id, aal, b.bill);
    else if (b?.city) await cityPaySet(user.id, aal, b.city);
    else if (b?.allow && b.allow.reason?.trim().length >= 10) await moneyAutoAllow(user.id, aal, b.allow.kind, b.allow.id, b.allow.reason);
    else return no('Say why, in at least 10 characters.');
  } catch (e) {
    return no(e instanceof Error ? e.message : 'Could not save.');
  }
  return NextResponse.json({ ok: true }, { headers: H });
}
