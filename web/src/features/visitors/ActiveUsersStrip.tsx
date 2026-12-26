import { InfoTip } from '@/components/InfoTip';
import { weekdayDateTo } from '@/lib/clock';

/** REQ-162: what app.visitor_active_users (migration 5830) returns. */
export interface ActiveUsers {
  unique_visitors: number | null;
  signed_in_active: { renters: number; owners: number; staff: number; total: number };
  visits_kept_since: string | null;
}

/** The last 30 days at a glance: one count of browsers, then the signed-in people by type. */
export function ActiveUsersStrip({ a }: { a: ActiveUsers | null }) {
  if (!a) return <p className="vs-empty" data-testid="vs-active">The 30-day figures could not be read. Reload the page.</p>;
  const s = a.signed_in_active;
  const cells: [string, string | number, string][] = [
    ['Unique visitors, 30 days', a.unique_visitors ?? 'Not kept', 'Each browser counted once over the last 30 days, not a sum of weeks. Bots and staff are left out.'],
    ['Signed-in, 30 days', s.total, 'People who signed in and used the site in the last 30 days, each counted once.'],
    ['Renters', s.renters, 'Signed-in renters active in the last 30 days.'],
    ['Owners', s.owners, 'Signed-in owners active in the last 30 days.'],
    ['Staff', s.staff, 'Signed-in staff active in the last 30 days.']
  ];
  return (
    <section className="vs-active" aria-label="Active in the last 30 days" data-testid="vs-active">
      {cells.map(([label, n, tip]) => (
        <div key={label} className="vs-active__cell">
          <div className="vs-active__n">{typeof n === 'number' ? n.toLocaleString('en-CA') : n}</div>
          <div className="vs-active__l">{label} <InfoTip text={tip} topic={label} /></div>
        </div>))}
      {a.unique_visitors === null && <p className="vs-active__note">Visits are kept from {a.visits_kept_since ? weekdayDateTo(`${a.visits_kept_since.slice(0, 10)}T12:00:00Z`) : 'a recent date'}, so a full 30 days is not there yet.</p>}
    </section>
  );
}
