import { readToken, signedPayload } from '@/server/links';
import { fileMissingResponse, fileResponse, findStoredDocument, generatedFile, isDocKind, validKey } from '@/server/files';

// The signed file links in emails (7 days; signed by the send-outbox Edge Function with LINK_SIGNING_KEY,
// purpose "doc"): /d/<token>. A link opens exactly the record it was made for; an expired or altered link
// says so. An insurer's adjuster has no account and knows us as Blind Spot Car Rental, so the page names no company, and for an
// invoice it asks them to reply to the email (REQ-1302).
export const dynamic = 'force-dynamic';

function expired(insurer: boolean): Response {
  const what = insurer ? '<p>Links in our emails work for 7 days. Reply to the email and we will send the document again.</p>'
    : '<p>Links in our emails work for 7 days. Sign in to find the same document in your account, or reply to the email and we will send it again.</p><p><a href="/sign-in">Sign in</a></p>';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Link expired</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5;color:#111}a{color:#111}</style></head>
<body><h1>This link has expired</h1>${what}</body></html>`;
  return new Response(html, { status: 410, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });
}

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await readToken<{ k: string; key: string }>('doc', token);
  if (!t || typeof t.k !== 'string' || typeof t.key !== 'string' || !validKey(t.key)) return expired((await signedPayload<{ k: string }>('doc', token))?.k === 'insurer_invoice');
  if (t.k === 'document') {
    const d = await findStoredDocument(t.key);
    if (d && !d.file) return fileMissingResponse(d.title);
    if (d?.file) return fileResponse(d.file);
  }
  const f = t.k !== 'document' && isDocKind(t.k) ? await generatedFile(t.k, t.key) : null;
  if (!f) return new Response('Not found', { status: 404, headers: { 'x-robots-tag': 'noindex' } });
  return fileResponse(f);
}
