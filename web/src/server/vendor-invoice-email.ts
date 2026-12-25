import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage } from '@/integrations/storage';
import { claimFileKind, MAX_VENDOR_FILE_BYTES } from '@/features/api-access/tools';
import { mimeFiles, type Mime } from '@/features/turo/email';
import { readAmounts } from '@/features/vendor-invoices/caption';
import { sha256Hex } from '@/server/links';

// REQ-1380 (7678): a known supplier's receipt by email. The database made the row in Vendor invoices to sort; this adds the amounts
// read from the words and its PDF or photo. A person files it: nothing is logged, charged or paid from here.
export async function vendorInvoiceFromEmail(emailId: string, m: Mime, raw: string): Promise<void> {
  // the PDF; with none, a picture big enough to be a receipt and not the logo of a signature
  const files = mimeFiles(raw).filter((f) => f.bytes.length <= MAX_VENDOR_FILE_BYTES && claimFileKind(f.bytes));
  const file = files.find((f) => claimFileKind(f.bytes)?.ext === 'pdf') ?? files.find((f) => f.bytes.length > 60_000);
  const kind = file ? claimFileKind(file.bytes) : null;
  const st = file && kind ? await storage() : null;
  const path = kind ? `vendor-invoices/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${kind.ext}` : '';
  if (st && file && kind) await st.put('documents', path, file.bytes, kind.mime);
  let used = false;
  try {
    const r = (await rpc('server_email_vendor_invoice' as never, { p: { id: emailId, ...readAmounts(m.text),
      ...(file && kind ? { file: { path, mime: kind.mime, sha256: await sha256Hex(file.bytes) } } : {}) } as unknown as Json } as never, { role: 'service_role' })) as unknown as { used_file?: boolean } | null;
    used = !!r?.used_file;
  } finally {
    if (st && !used) await st.remove('documents', path).catch(() => undefined);
  }
}
