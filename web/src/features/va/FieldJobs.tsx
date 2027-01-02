import type { ReactNode } from 'react';
import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { stop } from '@/lib/clock';
import { Badge, Card, PageHead, Table, t, label, type Col } from '@/features/admin/ui';
import { sentence } from '@/features/admin/words';
import { CarBoard, DayTimeline } from '@/features/va/FleetDay';
import { carBoard, type CalVehicle } from '@/features/va/carboard';
import { PhoneFold, type CarPic } from '@/features/phone/Phone';
import { PhoneTop, PhoneWork } from '@/features/phone/Work';
import { carRefs } from '@/features/car-picker/model';
import { CarCell } from '@/features/admin/revamp/CarCell';
import { jobsText, type ShiftJobs } from '@/features/field-portal/model';
import { AvailabilityMini } from '@/features/field-portal/AvailabilityMini';
import { PARTS, WEEKDAYS, WEEKDAYS_SHORT, cell, halfHours } from '@/features/field-portal/shift-picker';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

// The field jobs board (Fleet at /staff/fleet and an Admin at /admin/field-jobs; r35, 0880): who can be given a job (the academy
// state and next shift beside each name; the Admins always), the shifts field staff take, the next seven days with the days nobody
// works, the handovers and returns on those days, and every job of the next three days. Every action goes through ops_do.
type R = Record<string, unknown>;
export interface Person { id: string; name: string; admin: boolean; locked: boolean; eligible: boolean; next_shift: { starts_at: string; ends_at: string; on_now: boolean } | null;
  /** r35 SP (1770): availability, standing weekly shifts, shifts held in the next days and the minimum */
  availability?: { slots: string[]; note: string | null } | null; standing?: Array<{ id: string; words: string }>; claimed_ahead?: number; under_min?: boolean }
export interface Slot { id: string; starts_at: string; ends_at: string; capacity: number; note: string | null; people: Array<{ plan_id: string; staff_id: string; name: string }>;
  /** r35 S2 (1051): the jobs on the shift by kind */
  jobs?: ShiftJobs;
  /** r35 SP (1770): eligible people available (their grid) and free then; the people to ask (under their minimum) */
  available?: number; suggest?: Array<{ id: string; name: string; claimed: number }> }
export interface Board {
  staff: Person[]; slots: Slot[]; coverage: Array<{ day: string; slots: number; people: number }>;
  no_shift_days: Array<{ booking_id: string; booking_number: string; leg: string; at: string; day: string; vehicle_name: string; work_day: string | null }>;
  jobs: R[]; unscheduled: R[]; expiry: R[]; documents: R[];
  /** r35 SP (1770) */
  /** REQ-1529 (8005): the one job or shift an alert opened, whatever its day or state */
  one?: { job: R | null; slot: (Slot & { cancelled_at: string | null }) | null };
  availability_grid?: { eligible: number; cells: Record<string, number> }; rules?: { min: number; ahead: number; alert_hours: number; standing_ahead: number };
}
const KIND: Record<string, string> = { handover: 'Handover', return_check_in: 'Return check-out' };
const dayWord = (d: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${d.slice(0, 10)}T12:00:00Z`));

export function FieldJobsBoard({ b, cal, now, photos, base, focus, bookPics = {}, top, fieldPortal = false }: { /** an Admin whose role opens the field portal: only they get the link */ fieldPortal?: boolean; /** what stands under the title, above the board */ top?: ReactNode; /** the app's pictures, by booking number */ bookPics?: Record<string, CarPic>; b: Board; cal: CalVehicle[]; now: number; photos: Record<string, string | undefined>; base: '/staff' | '/admin';
  /** r48 (2960): the job or shift an alert opened (?job=, ?slot=) */
  focus?: { job?: string | null; slot?: string | null } }) {
  const page = base === '/staff' ? '/staff/fleet' : '/admin/field-jobs';
  const R = [page];
  const eligible = b.staff.filter((s) => s.eligible);
  const options = eligible.map((s) => [s.id, `${s.name}${s.admin ? ' (Admin)' : ''}${s.next_shift ? `, next shift ${t(s.next_shift.starts_at)}` : s.admin ? '' : ', no shift taken'}`] as [string, string]);
  const crew = b.staff.filter((s) => !s.admin);
  const crewOptions = crew.filter((s) => s.eligible).map((s) => [s.id, s.name] as [string, string]);
  // r35 S2 (1051): jobs belong to shifts; a job can be moved to another shift
  const slotOf = (id: unknown) => b.slots.find((s) => s.id === id);
  const slotOptions = b.slots.map((s) => [s.id, `${t(s.starts_at)} to ${t(s.ends_at)}${s.people.length ? `: ${s.people.map((p) => p.name).join(', ')}` : ': nobody yet'}`] as [string, string]);
  const under = crew.filter((s) => s.under_min);
  const late = (j: R) => !j.acknowledged_at && j.status === 'scheduled' && new Date(String(j.scheduled_at)).getTime() - now < 2 * 3600_000;
  const bookingHref = (n: unknown) => `${base}/bookings/${encodeURIComponent(String(n))}`;
  const pics = Object.fromEntries(Object.entries(photos).filter(([, v]) => v).map(([k, v]) => [k, { cut: null, photo: v! }]));
  const slotCols: Array<Col<R>> = [
      { key: 'starts_at', label: 'When', className: 'fj-when', render: (r) => <>{t(r.starts_at)} to {t(r.ends_at)}</> },
      { key: 'jobs', label: 'Jobs on it', className: 'wrap', render: (r) => { const s = r as unknown as Slot; const w = jobsText(s.jobs); return w ? <span className={s.people.length ? undefined : 'adm-flag adm-flag--red'} data-testid="slot-jobs">{w}{s.people.length ? '' : ', nobody on it'}</span> : <span className="muted">none yet</span>; } },
      { key: 'available', label: 'Available', className: 'wrap', render: (r) => { const s = r as unknown as Slot; return <span data-testid="slot-available">{s.available ?? 0} available{s.suggest?.length ? <>{' · ask '}{s.suggest.map((p) => <Act key={p.id} ops action="field_shift_plan_add" payload={{ slot: s.id, staff: p.id }} label={`Add ${p.name}`} variant="quiet" testId={`suggest-${s.id}-${p.id}`} refresh={R} done="Added." />)}</> : null}</span>; } },
      { key: 'people', label: 'Taken', className: 'wrap', render: (r) => {
        const s = r as unknown as Slot;
        return <>{s.people.length} of {s.capacity}{s.people.length ? <>: {s.people.map((p, i) => <span key={p.plan_id}>{i ? ', ' : ''}{p.name} <Act ops action="field_shift_plan_cancel" payload={{ id: p.plan_id }} label="Remove" variant="quiet" confirm={`Take ${p.name} off this shift?`} refresh={R} /></span>)}</> : null}</>;
      } },
      { key: 'act', label: '', render: (r) => <span className="adm-actions">
        <Act ops action="field_shift_plan_add" payload={{ slot: r.id }} label="Add a person" fields={[{ name: 'staff', label: 'Field staff', type: 'select', required: true, options: crewOptions }]} refresh={R} />
        <Act ops action="field_slot_cancel" payload={{ id: r.id }} label="Cancel shift" variant="quiet" confirm="Cancel this shift for everyone on it?" refresh={R} /></span> }];
  const jobCols: Array<Col<R>> = [
      { key: 'scheduled_at', label: 'When', className: 'fj-when', render: (r) => <><span className={late(r) ? 'adm-late' : undefined}>{t(r.scheduled_at)}</span>{r.work_day ? <span className="muted small" data-testid="work-day"><br />planned for {dayWord(String(r.work_day))}</span> : null}{r.place ? <span className="muted small"><br />{String(r.place)}</span> : null}</> },
      { key: 'kind', label: 'Kind', render: (r) => <>{sentence(r.kind)}{r.auto_created ? <span className="muted small"> · made from the booking</span> : null}</> },
      { key: 'vehicle_name', label: 'Car', render: (r) => <CarCell name={r.vehicle_name} sub={r.booking_number} photo={photos[String(r.vehicle_id)]} /> },
      { key: 'shift_slot_id', label: 'Shift', className: 'wrap', render: (r) => { const at = slotOf(r.shift_slot_id)?.starts_at ?? (r.shift_at as string | null | undefined); return at ? <span data-testid="job-shift">{t(at)}</span> : <span className="muted">no shift</span>; } },
      { key: 'assignee_name', label: 'Field staff', render: (r) => r.assignee_name ? <>{String(r.assignee_name)} {r.acknowledged_at ? <span className="muted small">acknowledged</span> : <span className="adm-flag adm-flag--red">not acknowledged</span>}</> : <span className="adm-flag adm-flag--red">nobody</span> },
      { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> },
      { key: 'act', label: '', render: (r) => ['done', 'cancelled'].includes(String(r.status)) ? null : <span className="adm-actions">
        <Act ops action="field_job_assign" payload={{ id: r.id }} label={r.assigned_to ? 'Reassign' : 'Assign'} testId={`assign-${String(r.id)}`} fields={[{ name: 'to', label: 'Field staff on a shift that day, or an Admin', type: 'select', required: true, options }]} refresh={R} />
        {r.assigned_to ? <Act ops action="field_job_unassign" payload={{ id: r.id }} label="Unassign" testId={`unassign-${String(r.id)}`} fields={[{ name: 'tell', label: 'Tell them', hint: 'Send them the message that the job was taken off.', type: 'bool' }]} refresh={R} done="Taken off." /> : null}
        {slotOptions.length ? <Act ops action="field_job_shift" payload={{ id: r.id }} label="To a shift" testId={`to-shift-${String(r.id)}`} fields={[{ name: 'slot', label: 'Shift', type: 'select', required: true, options: slotOptions }]} refresh={R} done="Moved to the shift." /> : null}
        <Act ops action="field_job_reschedule" payload={{ id: r.id }} label="Move" fields={[{ name: 'scheduled_at', label: 'When', type: 'datetime', required: true, value: r.scheduled_at }, { name: 'place', label: 'Place', type: 'address', value: r.place ?? '' }]} refresh={R} />
        <Act ops action="field_job_cancel" payload={{ id: r.id }} label="Cancel" fields={[{ name: 'reason', label: 'Reason', type: 'text', required: true }]} refresh={R} /></span> }];
  const noShift = (w: Board['no_shift_days'][number]) => <li key={`${w.booking_id}-${w.leg}`}>{w.leg === 'handover' ? 'Handover' : 'Return'} <Link prefetch={false} className="link" href={bookingHref(w.booking_number)}>{w.booking_number}</Link>, {w.vehicle_name}, {t(w.at)}{w.work_day ? `: planned for ${dayWord(w.work_day)}` : ': no day with shifts to move it to'}</li>;
  // REQ-1529: an alert about one job or one shift opens that one alone, done, cancelled or next month's too
  if (focus?.job || focus?.slot) {
    const job = focus.job ? b.one?.job ?? null : null, slot = !focus.job && focus.slot ? b.one?.slot ?? null : null;
    const ended = slot && (slot.cancelled_at || new Date(slot.ends_at).getTime() < now);
    return (
      <div className="fj-board" data-testid="field-one">
        <PageHead title={focus.job ? 'One field job' : 'One shift'}>
          {job?.booking_number ? <Link prefetch={false} className="btn btn--primary btn--sm" href={bookingHref(job.booking_number)}>Open {String(job.booking_number)}</Link> : null}
          <Link prefetch={false} className="btn btn--ghost btn--sm" href={page}>All field jobs</Link>
        </PageHead>
        <Card title={job ? `${sentence(job.kind)}${job.vehicle_name ? `, ${String(job.vehicle_name)}` : ''}` : slot ? `${t(slot.starts_at)} to ${t(slot.ends_at)}` : 'No longer kept'} testId="field-one-card">
          {job ? <Table order="one job" rows={[job]} carOf={false} cols={jobCols} /> : slot ? <Table order="one shift" rows={[slot as unknown as R]} carOf={false} cols={ended ? slotCols.slice(0, 4).filter((c) => c.key !== 'available') : slotCols} /> : <p className="small">This {focus.job ? 'job' : 'shift'} was removed.</p>}
          {job?.completed_at ? <p className="small">Finished {stop(t(job.completed_at))}</p> : null}
          {job?.status === 'cancelled' ? <p className="small">Cancelled{job.cancel_reason ? `: ${String(job.cancel_reason)}` : '.'}</p> : null}
          {slot?.cancelled_at ? <p className="small">This shift was cancelled {stop(t(slot.cancelled_at))}</p> : null}
          {job?.instructions ? <p className="small"><b>Instructions:</b> {String(job.instructions)}</p> : null}
        </Card>
      </div>);
  }
  return (
    <div className="fj-board">
      <PhoneTop testId="field-jobs-top" lead={b.unscheduled.length ? `${b.unscheduled.length} without a job` : 'Every handover has a job'} day={`${b.jobs.filter((j) => !j.assigned_to).length} unassigned`} menu={[{ href: base === '/staff' ? '/staff/fleet/plan' : '/admin/field-jobs/plan', label: "Plan next week's shifts", icon: 'calendar' }, ...(base === '/admin' ? [{ href: '/staff/field', label: 'Your own field jobs', icon: 'key' }] : [])]}>
      <PageHead title="Field jobs" kicker={`${b.unscheduled.length} without a job · ${b.jobs.filter((j) => !j.assigned_to).length} unassigned`} purpose="Today's handovers, returns and moves, then the next three days." />
      {top}
      <p className="small muted" data-testid="fleet-auto-note">Handover and return jobs are made from each confirmed booking, at its times and place.</p>
      {base === '/admin' && fieldPortal && <p className="small" data-testid="admin-field-portal">Jobs given to you open on the <Link prefetch={false} className="link" href="/staff/field">field portal</Link>. You do not need a Fleet role: an Admin has every action here.</p>}
      </PhoneTop>
      {b.no_shift_days.length > 0 && (
        <PhoneWork fold urgent title="On a day with no shifts" icon="alert" hint="Cover them or move the booking" count={b.no_shift_days.length} cars={carRefs(b.no_shift_days)} rows={b.no_shift_days.map((w) => ({ id: `${w.booking_id}-${w.leg}`, title: w.vehicle_name, sub: `${w.leg === 'handover' ? 'Handover' : 'Return'} · ${w.booking_number}`, note: `${t(w.at)}${w.work_day ? `, planned for ${dayWord(w.work_day)}` : ', no day with shifts to move it to'}`, pic: bookPics[w.booking_number] ?? null, href: bookingHref(w.booking_number) }))}><div className="alert alert--warn" role="status" data-testid="no-shift-days">
          <p><b>{b.no_shift_days.length === 1 ? 'One handover or return falls' : `${b.no_shift_days.length} handovers and returns fall`} on a day with no shifts.</b> Someone must cover {b.no_shift_days.length === 1 ? 'it' : 'them'}, or the booking time must move.</p>
          <CarBar rows={b.no_shift_days} /><ul>{/* order: the next day first */ <CarItems rows={b.no_shift_days} fold={3} foldId="no-shift-more">{noShift}</CarItems>}</ul>
        </div></PhoneWork>
      )}
      <div className="va-cols">
        <DayTimeline jobs={b.jobs} now={now} pics={pics} bookings={`${base}/bookings`} />
        <CarBoard rows={carBoard(cal, now)} now={now} pics={pics} carHref={(id) => `${base}/vehicles/${id}`} bookings={`${base}/bookings`} />
      </div>
      <div className="stack">
        <PhoneFold title="Shifts, next seven days" icon="calendar" count={b.slots.length} hint={under.length ? `${under.length} under the minimum` : null} urgent={under.length > 0}><Card title="Shifts, next seven days" testId="shifts">
          <ul className="fj-days" data-testid="coverage">{b.coverage.map((c) => (
            <li key={c.day} className={c.people === 0 ? 'is-empty' : undefined}><b>{dayWord(c.day)}</b><span>{c.people === 0 ? 'Nobody on a shift' : `${c.people} ${c.people === 1 ? 'person' : 'people'} on a shift`}</span><span className="small">{c.slots} open {c.slots === 1 ? 'slot' : 'slots'}</span></li>))}</ul>
          {b.availability_grid && <div data-testid="availability-grid"><p className="small"><b>Who is available when</b>: of {b.availability_grid.eligible} field {b.availability_grid.eligible === 1 ? 'person' : 'people'} who can take shifts, how many ticked each time. Publish where people are available.</p>
            {/* a table to assistive technology: rows (display: contents, so the grid lays out the cells) of headers and cells */}
            <div className="sp-heat" role="table" aria-label="Field staff available by weekday and part of the day">
              <div className="sp-heat__row" role="row"><b role="columnheader" className="sp-heat__corner"><span className="vh">Part of the day</span></b>{WEEKDAYS_SHORT.map((d) => <b key={d} role="columnheader">{d}</b>)}</div>
              {PARTS.map((p) => <div key={p.key} className="sp-heat__row" role="row"><b role="rowheader">{p.short}</b>{WEEKDAYS.map((w, i) => { const n = b.availability_grid!.cells[cell(i + 1, p.key)] ?? 0;
                return <span key={w + p.key} role="cell" className={n ? undefined : 'is-none'} title={`${w} ${p.label.toLowerCase()}: ${n} available`}>{n}</span>; })}</div>)}</div></div>}
          {under.length > 0 && <p className="alert alert--warn" role="status" data-testid="under-min"><span><b>Under the minimum</b> ({b.rules?.min} shifts in the next {b.rules?.ahead} days): {under.map((p) => `${p.name} (${p.claimed_ahead ?? 0})`).join(', ')}. They have a To do and a reminder.</span></p>}
          <div className="adm-actions"><Act ops action="field_slot_publish" label="Publish shifts" variant="primary" testId="publish-shifts" fields={[
            { name: 'starts_at', label: 'First day, start', type: 'datetime', required: true }, { name: 'ends_at', label: 'First day, end', type: 'datetime', required: true },
            { name: 'capacity', label: 'How many people', type: 'number', required: true, min: 1, max: 50, value: 1 },
            { name: 'repeat_days', label: 'Same hours for this many days', type: 'number', min: 1, max: 14, value: 7 }, { name: 'note', label: 'Note', type: 'text' }]} refresh={R} done="Published. Field staff can take them." /></div>
          <Table order="shifts by time, the next first" rows={b.slots as unknown as R[]} empty="No open shifts. Publish the coming week so field staff can take them." cols={slotCols} />
        </Card></PhoneFold>
        <PhoneFold title="Field staff" icon="users" count={b.staff.length}><Card title="Field staff" testId="field-people">
          <Table order="one row a person" rows={b.staff as unknown as R[]} empty="No field staff yet." cols={[
            { key: 'name', label: 'Name', render: (r) => <>{String(r.name)}{r.admin ? <span className="muted small"> · Admin</span> : null}</> },
            { key: 'locked', label: 'Academy', render: (r) => r.admin ? <span className="muted">not needed</span> : r.locked ? <span className="adm-flag adm-flag--red">not passed yet</span> : <span>passed or not required</span> },
            { key: 'next_shift', label: 'Next shift', render: (r) => { const n = r.next_shift as Person['next_shift']; return n ? <>{n.on_now ? 'on now, until ' : ''}{t(n.on_now ? n.ends_at : n.starts_at)}</> : <span className="muted">{r.admin ? 'none needed' : 'none taken'}</span>; } },
            // r35 SP (1770): when they can work, their standing shifts and the minimum
            { key: 'claimed_ahead', label: `Next ${b.rules?.ahead ?? 7} days`, render: (r) => r.admin ? null : <span className={r.under_min ? 'adm-flag adm-flag--red' : undefined} data-testid="claimed-ahead">{Number(r.claimed_ahead ?? 0)} of {b.rules?.min ?? 0}{r.under_min ? ', under' : ''}</span> },
            { key: 'availability', label: 'Usually available', className: 'wrap', render: (r) => { const p = r as unknown as Person; return p.admin ? null : <AvailabilityMini slots={p.availability?.slots} note={p.availability?.note} />; } },
            { key: 'standing', label: 'Standing shifts', className: 'wrap', render: (r) => { const p = r as unknown as Person; if (p.admin) return null; return <span className="adm-actions">
              {(p.standing ?? []).map((x) => <span key={x.id}>{x.words} <Act ops action="field_standing_end" payload={{ id: x.id }} label="End" variant="quiet" confirm={`End ${x.words} for ${p.name}? The shifts already claimed stay.`} refresh={R} /></span>)}
              {p.eligible && <Act ops action="field_standing_add" payload={{ staff: p.id }} label="Add standing" variant="quiet" testId={`standing-add-${p.id}`} refresh={R} done="Set. Matching shifts are claimed for them." fields={[
                { name: 'weekday', label: 'Every', type: 'select', required: true, value: '6', options: WEEKDAYS.map((w, i) => [String(i + 1), w] as [string, string]) },
                { name: 'start', label: 'From', type: 'select', required: true, value: '10:00', options: halfHours() }, { name: 'end', label: 'To', type: 'select', required: true, value: '18:00', options: halfHours() }]} />}</span>; } }]} />
        </Card></PhoneFold>
        <PhoneFold title="Handovers and returns without a job" icon="alert" count={b.unscheduled.length} urgent={b.unscheduled.length > 0}><Card title="Handovers and returns without a job" testId="unscheduled">
          <Table order="jobs to schedule, the next first" rows={b.unscheduled} limit={10} rowKey={(r) => `${r.booking_id}-${r.leg}`} empty="Every handover and return has a job." cols={[
            { key: 'at', label: 'When', render: (r) => t(r.at) }, { key: 'leg', label: 'Job', render: (r) => KIND[String(r.leg)] ?? label(r.leg) },
            { key: 'booking_number', label: 'Booking', render: (r) => <Link prefetch={false} className="link" href={bookingHref(r.booking_number)}>{String(r.booking_number)}</Link> },
            { key: 'vehicle_name', label: 'Car', render: (r) => <CarCell name={r.vehicle_name} photo={photos[String(r.vehicle_id)]} /> }, { key: 'place', label: 'Place', className: 'wrap' },
            { key: 'act', label: '', render: (r) => <Act action="field_job_create" payload={{ booking: r.booking_id, vehicle: r.vehicle_id, kind: r.leg }} label="Schedule" variant="primary" testId={`schedule-${String(r.booking_number)}-${String(r.leg)}`} fields={[
              { name: 'assigned_to', label: 'Assigned to', type: 'select', options }, { name: 'scheduled_at', label: 'When', type: 'datetime', required: true, value: r.at },
              { name: 'place', label: 'Place', type: 'address', required: true, value: r.place ?? 'Our location' }, { name: 'instructions', label: 'Instructions', type: 'textarea' }]} refresh={R} done="Scheduled." /> }]} />
        </Card></PhoneFold>
        <PhoneFold title="Jobs, next three days" icon="key" count={b.jobs.length}><Card title="Jobs, next three days" testId="jobs">
          <Table order="jobs by time, the next first" rows={b.jobs} limit={10} empty="No jobs." cols={jobCols} />
        </Card></PhoneFold>
        <PhoneFold title="Expiry watch" icon="clock" count={b.expiry.length}><Card title="Expiry watch" id="expiry"><Table order="To do: what expires first" rows={b.expiry} empty="Nothing expiring." cols={[{ key: 'due_at', label: 'Due', render: (r) => t(r.due_at) }, { key: 'title', label: 'What', className: 'wrap' }, { key: 'vehicle_name', label: 'Car', render: (r) => <CarCell name={r.vehicle_name} photo={photos[String(r.vehicle_id)]} /> },
          { key: 'act', label: '', render: (r) => <Link prefetch={false} className="link" href={`${base}/tasks/${String(r.id)}`}>Open</Link> }]} /></Card></PhoneFold>
        <PhoneFold title="Vehicle documents" icon="file" count={b.documents.length}><Card title="Vehicle documents"><Table list="fleet-documents" rows={b.documents} empty="No vehicle documents." cols={[{ key: 'created_at', label: 'Added', render: (r) => t(r.created_at) }, { key: 'kind', label: 'Kind', render: (r) => label(r.kind) }, { key: 'title', label: 'Title', className: 'wrap' },
          { key: 'vehicle_name', label: 'Car', render: (r) => <Link prefetch={false} className="link" href={`${base}/vehicles/${String(r.vehicle_id)}`}>{String(r.vehicle_name)}</Link> }]} /></Card></PhoneFold>
      </div>
    </div>
  );
}
