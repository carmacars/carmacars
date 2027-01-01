import Link from '@/components/Link';
import { NotFoundWays } from '@/features/access/NotFoundWays';
import { NOT_FOUND as N } from '@/features/site-pages/copy';

export const metadata = { title: 'Page not found', robots: { index: false } };

// data-page: a portal page answers its not-found inside the stream with status 200 (r48 loading.tsx);
// tests/lint/crawl-roles.mjs reads it as a 404
export default function NotFound() {
  return (
    <section className="nf on-dark" data-page="not-found">
      <div className="wrap nf__in">
        <p className="nf__code" aria-hidden="true">{N.code}</p>
        <div className="stack">
          <h1 className="d1">{N.h1}</h1>
          <NotFoundWays>
          <p className="lead muted">{N.lead}</p>
          <p className="row"><Link className="btn btn--primary btn--lg" href={N.buttons[0]![1]}>{N.buttons[0]![0]}</Link><Link className="btn btn--ghost btn--lg" href={N.buttons[1]![1]}>{N.buttons[1]![0]}</Link></p>
          <ul className="nf__links">{N.links.map(([l, h]) => <li key={h}><Link className="link" href={h}>{l}</Link></li>)}</ul>
          </NotFoundWays>
        </div>
      </div>
    </section>
  );
}
