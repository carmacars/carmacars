import '@/styles/field.css';
import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { door } from '@/server/door';
import { Checklist } from '@/features/field/Checklist';
import type { FieldJob } from '@/features/field/types';
import { when } from '@/features/agreement/model';
import { ContactButtons } from '@/features/phone/QuoButtons';

// Check-in or check-out from the booking page (migration 0130): the field portal's checklist, run by an Admin or an
// assistant on the job the database assigned to them (app.handover_open). The same screens, the same rules: the ready
// check, the readings, the photo set with its upload queue, damage marks, signatures; the database completes it.
// Release 42: the checklist is one screen (features/field/Checklist), the same here as in the field portal.
export async function HandoverRun({ userId, aal, job, number, base }: { userId: string; aal?: 'aal1' | 'aal2' | null; job: string; number: string; base: string }) {
  if (!/^[0-9a-f-]{36}$/.test(job)) notFound();
  const j = await door<FieldJob | null>(userId, 'field_read', 'job', { id: job }, aal).catch(() => null);
  if (!j || !j.booking || j.booking.booking_number !== number) notFound();
  const pickup = j.report_kind === 'pickup';
  return (
    <div className="stack fd-staff" data-testid="handover-run">
      <p><Link prefetch={false} className="link" href={base}>Booking {number}</Link></p>
      <header className="fd-card" data-testid="job-head">
        <p className="pt-kicker">{pickup ? 'Check in (pickup)' : 'Check out (return)'} · due {when(pickup ? j.booking.pickup_at : j.booking.return_at)}</p>
        <h1 className="d3">{j.vehicle.name}</h1>
        <p><b className="fd-big">{j.vehicle.plate}</b>{j.vehicle.colour ? ` · ${j.vehicle.colour}` : ''}</p>
        <p>{j.booking.renter?.name}</p>
        {j.booking.renter?.mobile ? <p><ContactButtons phone={j.booking.renter.mobile} name={j.booking.renter.name} booking={number} look="link" testId="ho-renter">{j.booking.renter.mobile}</ContactButtons></p> : null}
        {j.job.place && <p className="small">{j.job.place}</p>}
      </header>
      {/* completing re-renders this page (the action revalidates): the finished job shows the same completion screen
          as the checklist's own, so the message is not lost (release 5) */}
      {j.job.status === 'done'
        ? <div className="fd-screen stack" role="status" data-testid="field-done" data-guide="ho-done">
            <h2 className="d3">{pickup ? 'Checked in. The rental has started; the renter gets the photo report by email.'
              : 'Checked out. The kilometre and fuel charges are on the return statement; Fleet reviews the photos. A late return is charged only once someone chooses how, on the booking.'}</h2>
            {j.details_later && <p className="small" data-testid="job-details-owed">The photos and readings are still to add: open the photo report.</p>}
            <p className="fd-line is-ok" data-testid="job-done"><span aria-hidden="true">✓</span> Done {j.job.completed_at ? when(j.job.completed_at) : ''}</p>
            <Link prefetch={false} className="btn btn--primary fd-wide" href={`${base}/report`} data-testid="checklist-back">See the photo report</Link></div>
        : <Checklist j={j} back={`${base}/report`} backLabel="See the photo report" here={{ signNow: `${base}/sign-now`, self: `${base}/handover/${job}` }} />}
    </div>
  );
}
