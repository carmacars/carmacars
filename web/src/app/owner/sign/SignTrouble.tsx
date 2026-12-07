import Link from '@/components/Link';
import { SIGN } from '@/features/app-words/owner-docs';

// What the sign page shows when something on the server failed (logged): never a crashed page.
export function SignTrouble({ retry }: { retry?: React.ReactNode }) {
  return (
    <section className="stack" data-testid="sign-trouble" aria-labelledby="sg-trouble">
      <h1 className="d2" id="sg-trouble">{SIGN.troubleTitle}</h1>
      <p>{SIGN.troubleBody}</p>
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-3)' }}>
        {retry ?? <Link prefetch={false} className="btn btn--primary" href="/owner/sign">{SIGN.troubleRetry}</Link>}
        <Link prefetch={false} className="btn btn--ghost" href="/owner">{SIGN.troubleBack}</Link>
      </div>
      <p className="small muted">{SIGN.troubleCall}</p>
    </section>
  );
}
