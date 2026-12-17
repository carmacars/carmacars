import { door, sessionAal } from '@/server/door';
import { storage, type Bucket } from '@/integrations/storage';
import { currentUser } from '@/server/portal/data';

// The partner agreement's PDF for the field editor (REQ-157, 5280): the bytes on this site's own address (the editor reads
// them with pdf.js; a signed storage link on another address would need CORS). Admins only: the database checks the Admin
// (admin_read company_document_file), never cached.
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ version: string }> }) {
  const version = (await params).version;
  const user = await currentUser();
  if (!user) return new Response('Sign in first', { status: 401 });
  if (!/^[0-9a-f-]{36}$/.test(version)) return new Response('Not found', { status: 404 });
  const f = await door<{ bucket: string; path: string }>(user.id, 'admin_read', 'company_document_file', { version }, await sessionAal()).catch(() => null);
  if (!f?.bucket || !f.path) return new Response('Not found', { status: 404 });
  const bytes = await (await storage()).get(f.bucket as Bucket, f.path);
  if (!bytes) return new Response('Not found', { status: 404 });
  return new Response(bytes as unknown as BodyInit, { status: 200, headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } });
}
