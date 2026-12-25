import Link from '@/components/Link';
import { currentUser } from '@/server/portal/data';
import { OtherAccount } from '@/features/portal/OtherAccount';

export const metadata = { title: 'Booking not found', robots: { index: false } };

// REQ-1313: the same words for a number that does not exist and one of another account, so a number says nothing about others.
// data-page: read as a 404 by tests/lint/crawl-roles.mjs, as the site's own not-found page
export default async function BookingNotFound() {
  const user = await currentUser().catch(() => null);
  return (
    <section className="stack" data-page="not-found" data-testid="booking-not-found">
      <h1 className="d2">We could not find this booking in your account</h1>
      <div className="pt-card pt-card--next">
        <p>{user?.email ? <>You are signed in as <b>{user.email}</b>. </> : null}If the link came to another email address, sign in with that one.</p>
        <div className="row"><OtherAccount /><Link className="btn btn--ghost" href="/account">Your trips</Link></div>
      </div>
    </section>
  );
}
