import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';

// REQ-787 (6040): an owner lead books, moves or cancels their call from their page. The token in the body is the page's
// own; the database checks it, the free time and its own rate limit per page. No cache.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
const H = { 'cache-control': 'private, no-store' };
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { token?: string; action?: string; starts_at?: string; mode?: string; phone?: string; reason?: string };
  const token = String(b.token ?? '');
  if (!/^[0-9a-f]{64}$/.test(token)) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 400, headers: H });
  try {
    if (b.action === 'book') {
      const r = await rpc('server_meeting_link_book', { p_token: token, p: { starts_at: String(b.starts_at ?? ''), mode: b.mode === 'phone' ? 'phone' : 'video', phone: String(b.phone ?? '').slice(0, 40) } as unknown as Json }, SR);
      return NextResponse.json(r, { headers: H });
    }
    if (b.action === 'cancel') return NextResponse.json(await rpc('server_meeting_link_cancel', { p_token: token, p_reason: String(b.reason ?? '').slice(0, 300) }, SR), { headers: H });
    return NextResponse.json({ ok: false, error: 'action' }, { status: 400, headers: H });
  } catch {
    return NextResponse.json({ ok: false, error: 'error' }, { status: 500, headers: H });
  }
}
