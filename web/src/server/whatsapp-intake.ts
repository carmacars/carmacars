import 'server-only';
import { rpc } from '@/lib/db/repo';
import { linkedPhoneTakes, parseIntake } from '@/features/whatsapp-intake/parse';
import { whatsappAnswers } from '@/server/phone';
import { attachOldPhoto } from '@/server/old-photo-attach';
import { storeBugReport } from '@/server/bug-report-create';
import { takeReceiptPhotos } from '@/server/receipt-inbox';
import { MIN_HAPPENED } from '@/features/bug-report/logs';
import { addListingPhoto } from '@/server/listing-photo';
import { door } from '@/server/door';
import { runListingWorkerNow } from '@/server/listing-worker';
import { after } from 'next/server';

// REQ-890 (6579): a staff member's one-to-one WhatsApp message to the CarmaCars number, passed on by the server's poster
// (infra/vps/wa-relay). The database names the sender first (an active staff member whose phone matches); a stranger gets
// nothing back and nothing is kept. Then, as that person and with only their own rights:
//   photos + "CC-12345 in" or "CC-12345 out"  -> the booking's check-in or check-out photos (Add old photos, 5185)
//   "bug <what happened>" (+ photos)            -> a bug report, as from the bug button
//   photos + "CC 4219" (a fleet number)        -> that car's gallery (Add photos)
//   photos + "receipt"                          -> Expenses > Receipts sent in (REQ-977)
// An owner on the Agent desk's WhatsApp list (REQ-1218) is read first: any other words of theirs are a request to the agents.
// Check-in: the car is handed to the customer. Check-out: it comes back to us. Every answer is one short line the poster sends back.
const SR = { role: 'service_role' as const };
export interface WaIn { from: string; messageId: string; text: string; files: Blob[]; check?: boolean }
export interface WaOut { staff: boolean; owner?: boolean; reply: string | null }

const HELP = "Send the photos with the booking number and in or out, like: CC-12345 in. For a car's gallery use its fleet number, like: CC 4219. For a bug start with: bug. For a receipt start with: receipt.";

/** A stable id for one photo of one message, so WhatsApp delivering a message twice attaches it once. */
async function keyFor(messageId: string, i: number): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`wa:${messageId}:${i}`)));
  d[6] = (d[6]! & 0x0f) | 0x40; d[8] = (d[8]! & 0x3f) | 0x80;
  const h = Array.from(d.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const words = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'It did not work.');

/** REQ-1218 (7294): an owner on the Agent desk's WhatsApp list. Their words go to the agents. */
export const ownerWhatsapp = (phone: string, text: string, message: string | null, check = false) =>
  rpc('server_agent_wa_inbound' as never, { p_phone: phone, p_text: text, p_check: check, p_message: message } as never, SR) as unknown as Promise<{ contact?: boolean; reply?: string | null }>;

/** REQ-1555 (8024): "2" answers the agent's question that gave 2 as an answer. Not handled: it is an ordinary message. */
export const questionReply = (phone: string, text: string) =>
  rpc('server_agent_question_reply', { p_phone: phone, p_text: text }, SR) as unknown as Promise<{ handled: boolean; reply: string | null }>;

export async function handleWaIntake(o: WaIn): Promise<WaOut> {
  const uid = (await rpc('server_wa_sender', { p_from: o.from }, SR)) as unknown as string | null;
  // REQ-1555: WhatsApp is connected and answers: private chats are the webhook's then, and the linked phone keeps a staff member's photos and reports
  const connected = await whatsappAnswers();
  if (connected && !o.check && o.files.length < 2 && !linkedPhoneTakes(o.text, o.files.length > 0)) return { staff: !!uid, reply: null };
  if (!connected && !o.check && !o.files.length && o.text) {
    const q = await questionReply(o.from, o.text);
    if (q.handled) return { staff: !!uid, reply: q.reply };
  }
  // REQ-1218: an owner's words (anything that is not photos, a bug or a receipt) go to the agents
  if (!connected && (await ownerWhatsapp(o.from, '', null, true)).contact) {
    if (o.check) return { staff: !!uid, owner: true, reply: null };
    if (!uid || (!o.files.length && !parseIntake(o.text))) return { staff: !!uid, owner: true, reply: (await ownerWhatsapp(o.from, o.text, o.messageId || null)).reply ?? null };
  }
  if (!uid) return { staff: false, reply: null };
  if (o.check) return { staff: true, reply: null };
  const intake = parseIntake(o.text);
  const photos = async () => Promise.all(o.files.map(async (f) => new Uint8Array(await f.arrayBuffer())));

  if (!intake) return { staff: true, reply: o.files.length ? HELP : null };

  if (intake.kind === 'bug') {
    if (intake.text.length < MIN_HAPPENED) return { staff: true, reply: `Say what happened in at least ${MIN_HAPPENED} letters, starting with: bug` };
    try {
      const id = await keyFor(o.messageId, 0); // the same message twice is one report: the database refuses the second id
      await storeBugReport(uid, { happened: `Sent by WhatsApp: ${intake.text}`, severity: 'annoying', portal: 'staff', page: '/whatsapp' }, (await photos()).slice(0, 6),
        { site: 'https://carmacars.ca', userAgent: 'WhatsApp', id }, null);
      return { staff: true, reply: 'Bug report sent. Admins have it.' };
    } catch (e) {
      return { staff: true, reply: /already exists|duplicate key/i.test(words(e)) ? 'Bug report sent. Admins have it.' : `The bug report was not sent: ${words(e)}` };
    }
  }

  if (intake.kind === 'receipt') {
    if (!o.files.length) return { staff: true, reply: 'Send the receipt photo with the word receipt.' };
    const r = await takeReceiptPhotos({ source: 'whatsapp', from: o.from, messageRef: o.messageId, files: o.files });
    return { staff: true, reply: r.ok ? 'Receipt saved. It waits under Expenses, Receipts sent in.' : 'The receipt was not saved. Send it as a photo.' };
  }

  if (intake.kind === 'car') {
    if (!o.files.length) return { staff: true, reply: `Got it. Send the photos for car ${intake.code} now.` };
    const v = (await rpc('server_vehicle_by_code', { p_code: intake.code }, SR)) as unknown as { vehicle_id?: string; name?: string; car_code?: string } | null;
    if (!v?.vehicle_id) return { staff: true, reply: `No car has the number ${intake.code}.` };
    try {
      // the same path as an Admin's Add photos: the car's open listing, each photo sorted by the vision model, then submitted when complete
      const start = await door<{ intake_id: string }>(uid, 'ops_do', 'listing_start', { vehicle_id: v.vehicle_id }, null);
      let added = 0, why = '', complete = false;
      for (const bytes of (await photos()).slice(0, 20)) {
        try { complete = (await addListingPhoto(uid, { intake: start.intake_id, shot: 'auto', bytes }, null)).complete; added++; } catch (e) { why ||= words(e); }
      }
      if (added && complete) {
        await door(uid, 'ops_do', 'listing_submit', { intake: start.intake_id }, null).catch(() => undefined);
        after(async () => { try { await runListingWorkerNow({ maxJobs: 40, deadlineMs: 25_000 }); } catch { /* the cron sweep picks it up */ } });
      }
      if (!added) return { staff: true, reply: `No photos added to ${v.car_code ?? intake.code}: ${why || 'try again'}` };
      return { staff: true, reply: `Added ${plural(added, 'photo')} to ${v.name ?? v.car_code ?? intake.code}.${why ? ` Some were refused: ${why}` : ''}` };
    } catch (e) { return { staff: true, reply: `No photos added to ${intake.code}: ${words(e)}` }; }
  }

  // photos for a booking
  if (!intake.shot) return { staff: true, reply: `Is ${intake.booking} a check-in or a check-out? Send: ${intake.booking} in, or ${intake.booking} out.` };
  const word = intake.shot === 'pickup' ? 'check-in' : 'check-out';
  if (!o.files.length) return { staff: true, reply: `Got it. Send the photos for ${intake.booking} ${word} now.` };
  let added = 0, same = 0, why = '';
  for (const [i, bytes] of (await photos()).slice(0, 20).entries()) {
    try {
      const r = await attachOldPhoto(uid, { booking: intake.booking, kind: intake.shot, key: await keyFor(o.messageId, i), bytes }, null);
      if (r.duplicate) same++; else added++;
    } catch (e) { why ||= words(e); }
  }
  if (added + same === 0) return { staff: true, reply: `No photos added to ${intake.booking} ${word}: ${why || 'try again'}` };
  return { staff: true, reply: `Added ${plural(added + same, 'photo')} to ${intake.booking} ${word}.${why ? ` Some were refused: ${why}` : ''}` };
}
