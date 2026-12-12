import { pageMeta } from '@/features/seo/meta';
import { VerifyFile } from '@/features/signing/VerifyFile';
import { VERIFY } from '@/features/signing/verify-words';

export const metadata = pageMeta({ title: 'Check a signed CarmaCars document', path: '/verify', noindex: true,
  description: 'Check that a signed CarmaCars document (a rental agreement, an owner, partner, investment or staff agreement, a form or an evidence file) is exactly the one CarmaCars recorded.' });

// Tamper evidence (migration 0154; every signed document since 0193): every signed document's SHA-256 is recorded when it is stored. Choose the file: the
// browser computes its SHA-256 (the file never leaves the device) and asks whether CarmaCars recorded it.
export default function VerifyPage() {
  return (
    <section className="section"><div className="wrap stack-lg" style={{ maxWidth: '40rem' }}>
      <header className="stack"><h1 className="d2">{VERIFY.title}</h1>
        <p className="lead">{VERIFY.lead}</p></header>
      <VerifyFile />
      <p className="small muted">{VERIFY.stays}</p>
    </div></section>
  );
}
