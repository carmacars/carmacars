import { NextResponse } from 'next/server';
import { waRelayAuthorized } from '@/server/job-auth';
import { rpc } from '@/lib/db/repo';

// REQ-1532 (7987): the question to a partner about its car, posted in that partner's WhatsApp chat by the poster on the server
// (infra/vps/wa-relay). GET: { posts: [{ id, group, text }] } due now, only for a partner an Admin turned on, and { open: [{ id, chat,
// message }] }, the questions that wait for an answer. The database refuses a text with a name, a phone, an email or an amount.
// POST { id, ok, error, chat, message }: what became of one post. POST { answer_to, from, text, quoted }: what somebody in that chat
// wrote; the site takes a plain yes or no to that one question and nothing else. Same token as the staff intake, no other job reachable.
// POST { linked, new_link_at }: WhatsApp linked or unlinked the poster; new_link_at: it was linked with a new code.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request): Promise<Response> {
  if (!(await waRelayAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const [posts, open] = await Promise.all([rpc('server_partner_wa_pending', {}, SR), rpc('server_partner_wa_open', {}, SR)]);
  return NextResponse.json({ posts, open }, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: Request): Promise<Response> {
  if (!(await waRelayAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const text = (v: unknown, n: number) => (typeof v === 'string' && v ? v.slice(0, n) : undefined);
  if (b && typeof b.linked === 'boolean') {
    const at = typeof b.new_link_at === 'string' && !Number.isNaN(Date.parse(b.new_link_at)) ? new Date(b.new_link_at).toISOString() : undefined;
    await rpc('server_wa_relay_linked', { p_linked: b.linked, p_new_link_at: at }, SR);
    return NextResponse.json({ ok: true });
  }
  if (b && typeof b.answer_to === 'string') {
    if (!UUID.test(b.answer_to) || !/^\d{10,15}$/.test(String(b.from)) || !text(b.text, 1)) return NextResponse.json({ ok: false, error: 'bad request' }, { status: 400 });
    await rpc('server_partner_wa_answer', { p_id: b.answer_to, p_phone: String(b.from), p_text: String(b.text).slice(0, 300), p_quoted: b.quoted === true }, SR);
    return NextResponse.json({ ok: true });
  }
  if (!b || typeof b.id !== 'string' || !UUID.test(b.id) || typeof b.ok !== 'boolean') return NextResponse.json({ ok: false, error: 'bad request' }, { status: 400 });
  await rpc('server_partner_wa_done', { p_id: b.id, p_ok: b.ok, p_error: text(b.error, 200), p_chat: text(b.chat, 120), p_message: text(b.message, 120) }, SR);
  return NextResponse.json({ ok: true });
}
