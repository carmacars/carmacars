import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage } from '@/integrations/storage';
import { ocrRead } from '@/integrations/ocr';
import { fetchWhatsAppMedia, type IncomingMedia } from '@/integrations/meta-messaging';
import { claimFileKind, MAX_VENDOR_FILE_BYTES } from '@/features/api-access/tools';
import { captionAmounts, readAmounts } from '@/features/vendor-invoices/caption';
import { botReply, type BotFiled } from '@/features/vendor-invoices/reply';
import { sha256Hex } from '@/server/links';

// REQ-1018 (6520): the CarmaCars WhatsApp number as a bot for vendor invoices we paid. An Admin, Finance or Fleet member sends
// the photo or PDF with a caption ("214.50 hst 24.68 DJXR901 brakes"); a photo is also read by the server's own OCR for a
// plate, a VIN and the TOTAL line when the caption has none. The invoice is stored on no car and no owner, sorted to its car and
// owner, and the bot answers what it did. Anyone else's photo is not this bot's: null, and the usual auto-reply applies.
const SR = { role: 'service_role' as const };
type Take = { ok: boolean; reason?: string; result?: BotFiled };

export async function vendorInvoiceFromWhatsApp(m: IncomingMedia, o: { version: string; token: string }): Promise<string | null> {
  const who = (await rpc('server_whatsapp_vendor_invoice' as never, { p: { from: m.sender, check: true } } as never, SR).catch(() => null)) as unknown as { ok: boolean } | null;
  if (!who?.ok) return null;
  const bytes = await fetchWhatsAppMedia({ mediaId: m.mediaId, version: o.version, token: o.token, max: MAX_VENDOR_FILE_BYTES });
  if (!bytes) return 'The file could not be downloaded (8 MB at most). Send it again, or add it in Admin > Expenses.';
  const kind = claimFileKind(bytes);
  if (!kind) return 'Send the invoice as a photo (JPEG or PNG) or a PDF.';
  const path = `vendor-invoices/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${kind.ext}`;
  const st = await storage();
  await st.put('documents', path, bytes, kind.mime);
  const read = kind.ext === 'pdf' ? null : await ocrRead(bytes, { psm: 6 });
  const fromCaption = captionAmounts(m.caption);
  const amounts = fromCaption.amount_cents !== null ? fromCaption : readAmounts(read?.text ?? '');
  let r: Take | null;
  try {
    r = (await rpc('server_whatsapp_vendor_invoice' as never, { p: { from: m.sender, text: [m.caption, read?.text ?? ''].join('\n').slice(0, 4000), description: m.caption.slice(0, 300) || null,
      amount_cents: amounts.amount_cents, hst_cents: amounts.hst_cents, file: { path, mime: kind.mime, sha256: await sha256Hex(bytes) } } as unknown as Json } as never, SR)) as unknown as Take;
  } catch (e) { r = null; console.warn(`vendor invoice bot: ${e instanceof Error ? e.message.slice(0, 160) : 'error'}`); }
  if (!r?.ok || !r.result || r.result.duplicate) await st.remove('documents', path).catch(() => undefined);
  if (!r?.ok || !r.result) return 'That invoice was not saved. Add it in Admin > Expenses.';
  return botReply(r.result);
}
