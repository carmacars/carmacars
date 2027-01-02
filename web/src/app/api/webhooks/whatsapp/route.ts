import { NextResponse, after } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { e164, readWhatsapp, sendWhatsapp, verifyWhatsapp } from '@/integrations/whatsapp';
import { vendorInvoiceFromWhatsApp } from '@/server/vendor-invoice-bot';
import { whatsappNoNumber, whatsappStop } from '@/server/auto-reply';
import { agentTellWhatsapp } from '@/server/agents';
import { linkedPhoneTakes } from '@/features/whatsapp-intake/parse';
import { ownerWhatsapp, questionReply } from '@/server/whatsapp-intake';
import { whatsappPhoneEvent } from '@/server/phone';

// REQ-1536: WhatsApp on our number. A message joins the person's texts: the same record, order, rules and limits, and the answer goes back
// on WhatsApp. Trusted only with a valid signature. The sender of the webhook waits 2 seconds, so the work is done after the 200.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
const note = (what: string) => (e: unknown) => { console.warn(`whatsapp ${what}: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`); return null; };

export async function POST(req: Request) {
  const { TELNYX_API_KEY: key, TELNYX_PUBLIC_KEY: publicKey } = env();
  if (!key || !publicKey) return NextResponse.json({ received: false }, { status: 503 });
  const raw = await req.text();
  if (!(await verifyWhatsapp(raw, req.headers.get('telnyx-signature-ed25519'), req.headers.get('telnyx-timestamp'), publicKey))) return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'not JSON' }, { status: 400 }); }
  const d = readWhatsapp(body);
  if (!d) return NextResponse.json({ ignored: true });
  after(async () => {
    const cfg = (await rpc('server_meta_messaging', {}, SR).catch(note('settings'))) as unknown as { whatsapp_phone_id: string | null; on: { whatsapp: boolean } } | null;
    const from = e164(cfg?.whatsapp_phone_id);
    if (!cfg || !from || d.ours !== from) return;
    if (d.status) {
      // a status can arrive before our own send is on file
      await new Promise((ok) => setTimeout(ok, 3000));
      await rpc('server_whatsapp_status', { p: d.status }, SR).catch(note('status'));
      return;
    }
    const m = d.event!;
    if (!m.their_number) { if (m.direction === 'in') await whatsappNoNumber(m.text, m.quo_id).catch(note('hidden number')); return; }
    const reply = (text: string) => sendWhatsapp({ key, from, to: m.their_number!, text });
    if (m.direction === 'in') {
      // once per message: a delivery sent again does nothing twice
      if (!(await rpc('server_whatsapp_call_claim', { p_call: m.event_id }, SR).catch((e: unknown) => { note('claim')(e); return true; }))) return;
      // REQ-1555: the phone linked to the server reads a staff member's photos and bug reports: one reader, one answer
      if (linkedPhoneTakes(d.file ? d.file.caption : m.text, !!d.picture) && await rpc('server_whatsapp_linked_reads', { p_from: m.their_number }, SR).catch(note('reader'))) return;
      // REQ-1018: a vendor invoice photo or PDF from an Admin, Finance or Fleet number: sorted to its car and owner, answered
      const filed = d.file && cfg.on.whatsapp ? await vendorInvoiceFromWhatsApp(d.file, { key, from }).catch(note('vendor invoice')) : null;
      if (filed) { await reply(filed); return; }
      // REQ-1500: STOP (and unsubscribe) ends the WhatsApp follow-ups and, as the word STOP, every text to that number
      const stop = await whatsappStop(m.their_number.slice(1), m.text).catch(note('stop'));
      if (stop) m.text = 'STOP';
      // REQ-1555 (8024): the number of an answer to an agent's question
      const answer = cfg.on.whatsapp && !stop && !d.file ? await questionReply(m.their_number, m.text).catch(note('question')) : null;
      if (answer?.handled) { if (answer.reply) await reply(answer.reply); return; }
      // REQ-1174: an Admin's own WhatsApp number tells an agent what to do (not their "ok" to an alert); the reply says where it went
      // an owner on the Agent desk's list (REQ-1218) first: that answer comes to their phone
      const asks = cfg.on.whatsapp && !stop && !/^\W*(start|unstop|help|yes|no|ok|okay|k|thanks|thank you|got it|done)\W*$/i.test(m.text);
      const own = cfg.on.whatsapp && !stop ? await ownerWhatsapp(m.their_number, m.text, m.quo_id).catch(note('owner')) : null;
      if (own?.contact) { if (own.reply) await reply(own.reply); return; }
      const t = asks ? await agentTellWhatsapp(m.their_number, m.text).catch(note('agent')) : null;
      if (t?.handled) { if (t.reply) await reply(t.reply); return; }
    }
    try { await (await whatsappPhoneEvent(m, cfg.on.whatsapp)).followUp?.(); } catch (e) { note('message')(e); }
  });
  return NextResponse.json({ received: true });
}
