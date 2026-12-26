import { rpc } from '@/lib/db/repo';
import { getSettings } from '@/lib/site';
import { MONTHS } from '@/lib/dates';
import { REVIEWS } from '@/features/site-pages/copy';

// Our renters' reviews (public_reviews, approved by staff), then a link to the Google profile (site_settings.google_place_id).
// Nothing is invented and no rating is marked up as structured data.
type Review = { review_id: string; vehicle_label: string | null; rating: number; title: string | null; body: string | null; reviewer_first_name: string | null; review_month: string | null; staff_reply: string | null };

const Stars = ({ n }: { n: number }) => <span className="stars" role="img" aria-label={`${n} out of 5 stars`}>{'★'.repeat(Math.round(n))}{'☆'.repeat(5 - Math.round(n))}</span>;
const month = (iso: string | null) => (iso ? `${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : '');

/** The reviews to show, read once for the page. The home page leaves the whole section out while there are none (REQ-1342: two
 *  empty notes took 600 px). */
export const homeReviews = (limit = 6) => rpc('public_reviews', { p_vehicle: undefined, p_limit: limit, p_offset: 0 }).catch(() => []) as unknown as Promise<Review[]>;

export async function Reviews({ rows }: { rows: Review[] }) {
  const s = await getSettings();
  const link = s.google_place_id ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(s.google_place_id)}` : null;
  return (
    <div className="reviews stack">
      <ul className="reviews__list" aria-label="Reviews from our renters">{rows.map((r) => (
        <li className="review" key={r.review_id}>
          <Stars n={r.rating} />
          <blockquote>{r.title && <p><b>{r.title}</b></p>}<p>{r.body}</p></blockquote>
          <p className="review__by"><b>{r.reviewer_first_name}</b><span className="badge badge--outline" data-testid="review-verified">Verified rental</span><span className="muted small">{[r.vehicle_label, month(r.review_month)].filter(Boolean).join(', ')}</span></p>
          {r.staff_reply && <p className="small muted">Reply from {s.brand_name}: {r.staff_reply}</p>}
        </li>
      ))}</ul>
      {link && <p><a className="link" href={link} rel="noopener">{REVIEWS.gAll}</a></p>}
    </div>
  );
}
