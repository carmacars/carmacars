import { NextResponse, after } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { incomingMessages, sendMetaReply, verifyMetaSignature } from '@/integrations/meta-messaging';
import { autoReply, inboundAck } from '@/server/auto-reply';
import { sameSecret } from '@/lib/security/same-origin';

// AI auto-replies on Messenger and Instagram (release 36, migration 2110): Meta's webhook. GET is Meta's check
// when the webhook is added (the verify token of Program settings auto_reply_meta_verify_token); POST is a delivery,
// trusted only with a valid signature (the Worker's META_APP_SECRET; unset: nothing is read). Meta wants a 200 at once: the
// answers are worked out after it (the FAQ, the site's own AI, the To do for staff when unsure). WhatsApp: api/webhooks/whatsapp.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
interface Cfg { verify_token: string; graph_version: string; page_token: string | null; on: Record<'messenger' | 'instagram', boolean> }

export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get('hub.mode') !== 'subscribe') return new NextResponse('Not found', { status: 404 });
  const cfg = (await rpc('server_meta_messaging', {}, SR).catch(() => null)) as unknown as Cfg | null;
  const token = u.searchParams.get('hub.verify_token') ?? '';
  if (!cfg?.verify_token || !sameSecret(token, cfg.verify_token)) return new NextResponse('Forbidden', { status: 403 });
  return new NextResponse((u.searchParams.get('hub.challenge') ?? '').replace(/[^\w.-]/g, '').slice(0, 200), { headers: { 'content-type': 'text/plain' } });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 512_000) return NextResponse.json({ error: 'too large' }, { status: 413 });
  const secret = env().META_APP_SECRET ?? '';
  if (!(await verifyMetaSignature(raw, req.headers.get('x-hub-signature-256'), secret))) return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'not JSON' }, { status: 400 }); }
  const msgs = incomingMessages(body).slice(0, 10);
  if (msgs.length) {
    after(async () => {
      const cfg = (await rpc('server_meta_messaging', {}, SR).catch(() => null)) as unknown as Cfg | null;
      if (!cfg) return;
      for (const m of msgs) {
        if (!cfg.on[m.channel]) continue;
        const send = (text: string) => sendMetaReply({ channel: m.channel, to: m.sender, text, version: cfg.graph_version, pageToken: cfg.page_token });
        try {
          // REQ-1145: 1. the instant fixed line (once a day), 2. the answer, 3. the hand-over To do when unsure
          const ack = await inboundAck(m.channel, m.sender, null, m.text);
          if (ack.sent && ack.text) {
            const r = await send(ack.text);
            if (!r.ok) console.warn(`meta instant reply: not sent on ${m.channel} (${r.error ?? 'error'})`);
          }
          if (!ack.answer) continue;
          const o = await autoReply(m.channel, m.sender, m.text);
          const text = o.status === 'sent' && o.answer ? o.answer : o.handoff_text ?? null;
          if (!text) continue;
          const r = await send(text);
          if (!r.ok) console.warn(`meta auto-reply: not sent on ${m.channel} (${r.error ?? 'error'})`);
        } catch (e) { console.warn(`meta auto-reply: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`); }
      }
    });
  }
  return NextResponse.json({ received: msgs.length });
}
