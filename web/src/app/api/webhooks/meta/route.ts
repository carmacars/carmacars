import { NextResponse, after } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { incomingCalls, incomingMedia, incomingMessages, sendMetaReply, verifyMetaSignature } from '@/integrations/meta-messaging';
import { vendorInvoiceFromWhatsApp } from '@/server/vendor-invoice-bot';
import { autoReply, whatsappStop, inboundAck } from '@/server/auto-reply';
import { agentTellWhatsapp } from '@/server/agents';
import { sameSecret } from '@/lib/security/same-origin';

// AI auto-replies on Messenger, Instagram and WhatsApp (release 36, migration 2110): Meta's webhook. GET is Meta's check
// when the webhook is added (the verify token of Program settings auto_reply_meta_verify_token); POST is a delivery,
// trusted only with a valid signature (the Worker's META_APP_SECRET; unset: nothing is read). Meta wants a 200 at once: the
// answers are worked out after it (the FAQ, the free Workers AI allowance, the To do for staff when unsure).
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
interface Cfg { verify_token: string; graph_version: string; page_token: string | null; whatsapp_phone_id: string | null; call_text: string | null; on: Record<'messenger' | 'instagram' | 'whatsapp', boolean> }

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
  const calls = incomingCalls(body).slice(0, 5);
  const media = incomingMedia(body).slice(0, 5);
  if (msgs.length || calls.length || media.length) {
    after(async () => {
      const cfg = (await rpc('server_meta_messaging', {}, SR).catch(() => null)) as unknown as Cfg | null;
      if (!cfg) return;
      // REQ-524: a call on WhatsApp gets one reply (once per call id) that points to the regular phone line
      for (const k of calls) {
        if (!cfg.on.whatsapp || !cfg.call_text || (k.to && cfg.whatsapp_phone_id && k.to !== cfg.whatsapp_phone_id)) continue;
        try {
          if (!(await rpc('server_whatsapp_call_claim', { p_call: k.id }, SR))) continue;
          const r = await sendMetaReply({ channel: 'whatsapp', to: k.from, text: cfg.call_text, version: cfg.graph_version, pageToken: null, whatsappToken: env().WHATSAPP_TOKEN ?? null, whatsappPhoneId: cfg.whatsapp_phone_id });
          if (!r.ok) console.warn(`meta call reply: not sent (${r.error ?? 'error'})`);
        } catch (e) { console.warn(`meta call reply: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`); }
      }
      // REQ-1018 (6520): a vendor invoice photo or PDF from an Admin, Finance or Fleet number: sorted to its car and owner, answered
      for (const m of media) {
        const token = env().WHATSAPP_TOKEN ?? null;
        if (!token || !cfg.whatsapp_phone_id || (m.to && m.to !== cfg.whatsapp_phone_id)) continue;
        try {
          const text = await vendorInvoiceFromWhatsApp(m, { version: cfg.graph_version, token });
          if (!text) continue;
          const r = await sendMetaReply({ channel: 'whatsapp', to: m.sender, text, version: cfg.graph_version, pageToken: null, whatsappToken: token, whatsappPhoneId: cfg.whatsapp_phone_id });
          if (!r.ok) console.warn(`vendor invoice bot: reply not sent (${r.error ?? 'error'})`);
        } catch (e) { console.warn(`vendor invoice bot: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`); }
      }
      for (const m of msgs) {
        // a WhatsApp delivery for another number of the account is not ours to answer
        if (m.channel === 'whatsapp' && m.to && cfg.whatsapp_phone_id && m.to !== cfg.whatsapp_phone_id) continue;
        // REQ-1500: STOP counts also while the automatic answers are off
        if (m.channel === 'whatsapp' && (await whatsappStop(m.sender, m.text).catch(() => false))) continue;
        if (!cfg.on[m.channel]) continue;
        const send = (text: string) => sendMetaReply({ channel: m.channel, to: m.sender, text, version: cfg.graph_version, pageToken: cfg.page_token,
          whatsappToken: env().WHATSAPP_TOKEN ?? null, whatsappPhoneId: cfg.whatsapp_phone_id });
        try {
          // REQ-1174 (7221): an Admin's own WhatsApp number tells an agent what to do; the reply says where it went
          if (m.channel === 'whatsapp') {
            const t = await agentTellWhatsapp(m.sender, m.text).catch(() => ({ handled: false }) as { handled: boolean; reply?: string });
            if (t.handled) { if (t.reply) await send(t.reply); continue; }
          }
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
  return NextResponse.json({ received: msgs.length, calls: calls.length, media: media.length });
}
