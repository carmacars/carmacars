import Link from '@/components/Link';

/** REQ-1516: a record or page that is not there keeps the person in their portal, with its menu. The public "Wrong turn" page
 *  offered staff the fleet to rent. data-page: read as a 404 by tests/lint/crawl-roles.mjs. */
export function PortalNotFound({ home, label }: { home: string; label: string }) {
  return (
    <section className="stack" data-page="not-found" data-testid="portal-not-found">
      <h1 className="d2">This page is not here</h1>
      <div className="pt-card pt-card--next">
        <p>The record may have been removed, the link may be mistyped, or your role does not include this page.</p>
        <div className="row"><Link className="btn btn--primary" href={home}>{label}</Link></div>
      </div>
    </section>
  );
}
