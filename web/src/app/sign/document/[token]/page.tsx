import '@/styles/portal.css';
import '@/styles/ui-kit.css';
import { rpc } from '@/lib/db/repo';
import { when } from '@/features/agreement/model';
import { pageMeta } from '@/features/seo/meta';
import type { SignLink } from '@/features/pdf-sign/model';
import { SignDocument } from '@/features/pdf-sign/SignDocument';
import { requestMeta } from '@/server/request';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'A document to sign', path: '/sign/document', noindex: true, description: 'Read a document sent to you and sign it with your own link.' });

// REQ-1339 (7552): a PDF someone sent for signature. The link is the key: it opens this one document with this signer's own
// places. A link that is wrong, expired, used or voided gets one and the same page, which says nothing about the document.
export default async function SignDocumentPage({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token;
  const link = (await rpc('server_pdf_sign_open', { p_token: token, p_ip: (await requestMeta()).ip ?? '' }, { role: 'service_role' }).catch(() => null)) as unknown as SignLink | null;
  return (
    <div className="pt"><div className="wrap pt__body stack-lg" style={{ maxWidth: '52rem' }}>
      {!link ? <header className="stack" data-testid="sign-doc-closed"><h1 className="d2">This link does not open a document</h1>
        <p className="muted">It may have been used, replaced by a newer link, or ended. Look for the latest email, or ask the sender for a new link.</p></header> : <>
        <header className="stack"><p className="pt-kicker">Document to sign</p><h1 className="d2" style={{ overflowWrap: 'anywhere' }}>{link.title}</h1>
          <p className="muted">{link.name}, {link.sender} asks you to read and sign this. Link works until: {when(link.expires_at)}</p></header>
        <SignDocument token={token} link={link} />
      </>}
    </div></div>
  );
}
