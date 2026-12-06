import { door, sessionAal } from '@/server/door';
import { storage } from '@/integrations/storage';
import { currentUser } from '@/server/portal/data';
import { PDF_SOURCE_KEY } from '@/features/company-documents/pdf-layout';

// REQ-738: the PDF of a "PDF to sign" version as uploaded, for the Admin page that places the boxes and for the listed
// signers who read it before signing. The bytes come through the website itself (never a link to the storage server). The
// database checks the Admin (admin_read company_document_sign_facts).
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ version: string }> }) {
  const version = (await params).version;
  const user = await currentUser();
  if (!user) return new Response('Sign in', { status: 401 });
  if (!/^[0-9a-f-]{36}$/.test(version)) return new Response('Not found', { status: 404 });
  const f = await door<{ fields: Record<string, string> }>(user.id, 'admin_read', 'company_document_sign_facts', { version }, await sessionAal()).catch(() => null);
  const key = f?.fields?.[PDF_SOURCE_KEY];
  if (!key) return new Response('Not found', { status: 404 });
  const bytes = await (await storage()).get('agreements', key);
  if (!bytes) return new Response('Not found', { status: 404 });
  return new Response(bytes as unknown as BodyInit, { headers: { 'content-type': 'application/pdf', 'cache-control': 'private, no-store', 'content-disposition': 'inline; filename="document.pdf"', 'x-content-type-options': 'nosniff' } });
}
