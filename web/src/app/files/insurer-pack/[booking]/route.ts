import { PDFDocument } from 'pdf-lib';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal } from '@/server/door';
import { fileMissingResponse, fileResponse, findStoredDocument, generatedFile, mayDownload } from '@/server/files';

// REQ-608: one PDF for an insurance replacement, the rental agreement then the latest invoice, for the insurer: the
// Blind Spot agreement (never the CarmaCars one: nothing sent to an insurer names CarmaCars) and the invoice as View PDF
// prints it (5560: the latest edit). The separate files stay on the rental's page. /files/insurer-pack/<booking number>.
// Who may: those who work insurance replacements (the database checks, as on the rental's page).
export const dynamic = 'force-dynamic';

type Rental = { booking: { id: string; booking_number: string }; invoice: { id: string; invoice_number: string } | null };
type Versions = { versions?: Array<{ version_no: number; blindspot: string | null }> };

export async function GET(req: Request, { params }: { params: Promise<{ booking: string }> }) {
  const { booking } = await params;
  const nf = (why = 'Not found') => new Response(why, { status: 404, headers: { 'x-robots-tag': 'noindex', 'cache-control': 'private, no-store' } });
  if (!/^[A-Za-z]{2,4}-\d{3,8}$/.test(booking)) return nf();
  const user = await currentUser();
  if (!user) return nf();
  const aal = await sessionAal();
  const x = await door<Rental>(user.id, 'ops_read', 'insurer_rental', { booking }, aal).catch(() => null);
  if (!x) return nf();
  if (!x.invoice) return nf('No invoice yet: make the invoice on the rental\'s page first.');
  const st = await door<Versions>(user.id, 'ops_read', 'agreement_state', { booking: x.booking.id }, aal).catch(() => null);
  // the newest version only: an older Blind Spot agreement is never sent in place of the current one
  const latest = [...(st?.versions ?? [])].sort((a, b) => b.version_no - a.version_no)[0];
  const bs = latest?.blindspot ?? null;
  if (!bs) return nf('No Blind Spot agreement on the latest version yet: generate it from the booking\'s Rental agreements card first.');
  const doc = await findStoredDocument(bs);
  if (!doc?.file) return fileMissingResponse(doc?.title ?? 'The Blind Spot rental agreement');
  if (!(await mayDownload(user.id, 'insurer_invoice', x.invoice.id))) return nf();
  const inv = await generatedFile('insurer_invoice', x.invoice.id, user.id);
  if (!inv) return nf();
  const out = await PDFDocument.create();
  for (const bytes of [doc.file.bytes, inv.bytes]) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
  }
  out.setTitle(`Rental agreement and invoice ${x.invoice.invoice_number}`);
  out.setAuthor('Blind Spot Car Rental');
  out.setProducer('Blind Spot Car Rental');
  out.setCreator('Blind Spot Car Rental');
  const bytes = await out.save();
  return fileResponse({ bytes, fileName: `blindspot-agreement-and-invoice-${x.invoice.invoice_number}.pdf`, contentType: 'application/pdf' }, new URL(req.url).searchParams.has('download'));
}
