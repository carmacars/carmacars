import { redirect } from 'next/navigation';
import { currentUser } from '@/server/portal/data';
import { feeBreakdownCsvFile, fileResponse, generatedFile, isDocKind, mayDownload, validKey } from '@/server/files';
import { readToken } from '@/server/links';

// A generated document for a signed-in person (portals and admin screens): /files/<kind>/<record>.
// The database decides who may download it (app.file_access): staff by function, each customer only
// their own final records.
export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: Promise<{ kind: string; key: string }> }) {
  const { kind, key: raw } = await params;
  let key = '';
  try { key = decodeURIComponent(raw); } catch { return new Response('Not found', { status: 404 }); }
  if (!isDocKind(kind) || !validKey(key)) return new Response('Not found', { status: 404 });
  const url = new URL(req.url);
  // REQ-844: the app has no session cookie; it opens this address with a five minute link made for this person and this file
  // (the mobile API's owner.fileLink, after the same check). The check below runs again either way.
  const linked = url.searchParams.has('t') ? await readToken<{ u: string; k: string; key: string }>('file-link', url.searchParams.get('t')) : null;
  const userId = (await currentUser())?.id ?? (linked && linked.k === kind && linked.key === key ? linked.u : null);
  if (!userId) redirect(`/sign-in?next=${encodeURIComponent(url.pathname)}`);
  if (!(await mayDownload(userId, kind, key))) return new Response('Not found', { status: 404 });
  // REQ-973 (6570): the fee breakdown also comes as a CSV (?format=csv), after the same access check
  const csv = kind === 'owner_fee_breakdown' && url.searchParams.get('format') === 'csv';
  const f = csv ? await feeBreakdownCsvFile(key, userId) : await generatedFile(kind, key, userId);
  if (!f) return new Response('Not found', { status: 404 });
  return fileResponse(f, csv || url.searchParams.has('download'));
}
