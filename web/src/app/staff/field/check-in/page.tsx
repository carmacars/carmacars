import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { GetForm } from '@/components/GetForm';
import { pageMeta } from '@/features/seo/meta';
import { requireStaff, sessionAal, door } from '@/server/door';
import { when } from '@/features/agreement/model';
import { checkGroups, checkRows, type CheckRow } from '@/features/field/check-list';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Check-in', path: '/staff/field/check-in', noindex: true, description: 'Your check-ins and check-outs to do, today first, then late ones, and the ones just done.' });

function Row({ r, title, testId, closed }: { r: CheckRow; title: string; testId: string; closed?: string }) {
  const words = <><b>{title}: {r.renter ?? 'Renter'}</b>
    <span className="small">{when(r.at)} · {r.car}{r.plate ? `, ${r.plate}` : ''}. {r.booking_number}{!r.opens && closed ? `. ${closed}` : ''}</span></>;
  return r.opens ? <Link prefetch={false} href={`/staff/field/jobs/${r.id}`} data-testid={testId}>{words}</Link> : <div className="fp-result" data-testid={testId}>{words}</div>;
}

// REQ-1390: every check-in and check-out still to do, today first (BR-507), one tap from the screen that does it, then the ones done in the last 7 days.
export default async function FieldCheckIn({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, sp] = await Promise.all([requireStaff('field', '/staff/field/check-in'), searchParams]);
  const aal = await sessionAal();
  const [all, recent] = await Promise.all([door<CheckRow[]>(user.id, 'field_read', 'check_list', {}, aal).catch(() => null),
    door<CheckRow[]>(user.id, 'field_read', 'check_list', { done: true }, aal).catch(() => null)]);
  const q = (sp.q ?? '').trim();
  const rows = checkRows(all ?? [], q), done = checkRows(recent ?? [], q);
  return (
    <>
      <header className="fd-home"><h1 className="fd-home__h">Check-in</h1></header>
      {/* the header already searches every booking: this filter is for a list too long to scan */}
      {((all?.length ?? 0) + (recent?.length ?? 0) > 5 || q) && <GetForm action="/staff/field/check-in" role="search" className="fp-form">
        <div className="field"><label className="label" htmlFor="ci-q">Name, plate or booking number</label>
          <input id="ci-q" name="q" className="input" defaultValue={q} autoComplete="off" data-testid="check-q" /></div>
        <button type="submit" className="btn btn--ghost fd-wide">Search</button>
      </GetForm>}
      {all === null ? <p className="error" role="alert">The list did not load. <Link prefetch={false} className="link" href="/staff/field/check-in">Try again</Link>.</p>
        : rows.length === 0 ? <p className="small" data-testid="check-none">{q ? 'No check-in or check-out of yours matches that.' : 'Nothing to check in or out.'}</p>
        : <div data-testid="check-list">{checkGroups(rows).map((g) => <section key={g.title} aria-label={g.title}>
          <h2 className="fp-group-h">{g.title}</h2>
          <ul className="fp-results">{/* order: checkGroups */ /* cars: a field person's own jobs, searched by name, plate or number */ g.rows.map((r) => (
          <li key={r.id}>{r.unrecorded ? <div className="fp-result" data-testid={`check-unrecorded-${r.booking_number}`}>
            <b>Check-out{r.late ? ', late' : ''}: {r.renter ?? 'Renter'}</b>
            <span className="small">{when(r.at)} · {r.car}{r.plate ? `, ${r.plate}` : ''}. {r.booking_number}. The check-in was never recorded.</span>
            <Act ops action="pickup_record_booked_time" payload={{ booking: r.booking_number }} label="It is back: start the check-out" variant="primary"
              go={`/staff/field/jobs/${r.id}`} testId={`check-out-unrecorded-${r.booking_number}`} />
          </div> : <Row r={r} title={`${r.kind === 'pickup' ? 'Check-in' : 'Check-out'}${r.late ? ', late' : ''}`} testId={`check-${r.booking_number}`}
            closed="Opens 36 hours before." />}</li>))}
          </ul></section>)}
        </div>}
      {/* BR-507: what was just done stays in sight */}
      {recent === null ? <p className="error" role="alert">What was done did not load. <Link prefetch={false} className="link" href="/staff/field/check-in">Try again</Link>.</p>
        : done.length > 0 && <section aria-labelledby="ci-done">
          <h2 className="fp-group-h" id="ci-done">Done in the last 7 days</h2>
          <ul className="fp-results" data-testid="check-done">{/* order: newest first */ /* cars: a field person's own jobs, searched by name, plate or number */ done.map((r) => (
            <li key={`${r.id}-${r.kind}`}><Row r={r} title={r.kind === 'pickup' ? 'Checked in' : 'Checked out'} testId={`check-done-${r.kind}-${r.booking_number}`} /></li>))}</ul>
        </section>}
      <p className="small"><Link prefetch={false} className="link" href="/staff/field/help">Not on this list? Find any booking</Link></p>
    </>
  );
}
