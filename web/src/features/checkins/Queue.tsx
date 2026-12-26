import Link from '@/components/Link';
import { Card } from '@/features/admin/ui';
import { BUCKETS, BUCKET_TONE, WHY_WORDS, byBucket, dayWords, dueIn, type Bucket, type Queue as Q } from './model';
import './checkins.css';
import { PhoneOrder, PhoneSlot, PhoneTop, PhoneWork } from '@/features/phone/Work';
import { carRefs } from '@/features/car-picker/model';
import { carPics } from '@/server/car-pics';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

// The check-in visit queue (release 50, migration 4000): the same for an Admin, customer service, Fleet and field work.
// Booked, due, overdue (soft: a suggestion to the renter, never a fee) and done in the last 30 days, then the long rentals
// whose next visit is still ahead. Each visit opens its checklist.
export async function CheckinQueue({ q, base, show }: { q: Q; base: string; show?: string }) {
  const groups = byBucket(q.visits);
  const tab = (BUCKETS.find(([k]) => k === show)?.[0] ?? null) as Bucket | null;
  const pics = await carPics(q.visits); // the app's rows (REQ-1323)
  const shown = tab ? BUCKETS.filter(([k]) => k === tab) : BUCKETS;
  return (
    <div className="stack" data-testid="checkin-queue" data-guide="checkin-queue">
      {!q.settings.enabled && <p className="alert alert--warn" role="status"><span>Check-in visits are off in Program settings: no new visits or reminders.</span></p>}
      <PhoneTop lead={groups.overdue.length ? `${groups.overdue.length} overdue` : groups.due.length + groups.booked.length ? `${groups.due.length + groups.booked.length} to do` : 'No visit is due'} day={`A visit about every ${q.settings.interval_days} days`} figures={([['overdue', 'alert'], ['due', 'clock'], ['booked', 'calendar'], ['done', 'check']] as Array<[Bucket, string]>).map(([k, icon]) => ({ key: k, icon, value: groups[k].length, label: BUCKETS.find(([x]) => x === k)![1], urgent: k === 'overdue' && groups[k].length > 0, href: tab === k ? `${base}/check-ins` : `${base}/check-ins?show=${k}`, testId: `checkin-tab-${k}` }))}>
      <p className="small muted">For rentals of {q.settings.min_days} days or more, long-term weekly rentals and rideshare drivers: about every {q.settings.interval_days} days, the renter reminded {q.settings.lead_days} days before. A suggestion to the renter, never a requirement or a fee.</p>
      <nav className="ci-tabs" aria-label="Show">
        <Link prefetch={false} className={`btn btn--sm ${tab ? 'btn--ghost' : 'btn--primary'}`} href={`${base}/check-ins`}>All</Link>
        {BUCKETS.map(([k, l]) => <Link key={k} prefetch={false} className={`btn btn--sm ${tab === k ? 'btn--primary' : 'btn--ghost'}`} href={`${base}/check-ins?show=${k}`} aria-current={tab === k ? 'page' : undefined} data-testid={`checkin-tab-${k}`}>{l} ({groups[k].length})</Link>)}
      </nav></PhoneTop>
      {tab && <PhoneWork grouped rows={[{ id: 'all', icon: 'list', title: 'Show every visit', href: `${base}/check-ins` }]}>{null}</PhoneWork>}
      <CarBar rows={shown.flatMap(([k]) => groups[k])} />
      <PhoneOrder>
      {/* order: overdue first */ shown.map(([k, label]) => (
        <PhoneSlot key={k} at={k === 'overdue' ? 0 : 1}><PhoneWork title={label} count={groups[k].length} testId={`checkin-bucket-${k}`} empty={tab === k ? { icon: 'check', title: 'None' } : null} cars={carRefs(groups[k])} carBar={false} rows={groups[k].map((v) => { const over = v.status === 'done' || v.status === 'skipped'; return { id: v.id, href: `${base}/check-ins/${v.id}`, title: v.vehicle_name ?? 'Car', sub: `${v.renter_name ?? 'Renter'} \u00b7 ${v.booking_number}`, pic: pics[v.vehicle_id] ?? null, urgent: k === 'overdue', testId: 'checkin-open',
          note: v.status === 'done' ? `Done ${v.done_at ? dayWords(v.done_at.slice(0, 10)) : ''}${v.odometer_km ? `, ${v.odometer_km.toLocaleString('en-CA')} km` : ''}` : v.status === 'skipped' ? `Skipped: ${v.closed_reason ?? ''}` : v.time_words,
          pills: over ? [...(v.damage_found ? [{ label: 'Damage found', tone: 'red' as const }] : []), ...(v.plate ? [{ label: v.plate }] : [])] : [{ label: dueIn(v.due_on, q.today).replace(/^./, (c) => c.toUpperCase()), tone: k === 'overdue' ? 'red' as const : k === 'due' ? 'warn' as const : 'ink' as const }, ...(v.plate ? [{ label: v.plate }] : [])],
          act: over ? undefined : <Link prefetch={false} className="btn btn--sm btn--primary" href={`${base}/check-ins/${v.id}`}>Do the visit</Link> }; })}>
        <Card title={`${label} (${groups[k].length})`} testId={`checkin-bucket-${k}`}>
          {groups[k].length === 0 ? <p className="small muted">None.</p> : (
            <ul className="ci-list">{/* order: the visit due first */ <CarItems rows={groups[k]}>{(v) => (
              <li key={v.id} className="ci-row" data-testid="checkin-row">
                <span className="stack" style={{ gap: 0 }}>
                  <b>{v.vehicle_name}{v.plate ? ` (${v.plate})` : ''}</b>
                  <span className="small">{v.renter_name ?? 'Renter'}, booking {v.booking_number}</span>
                  <span className="small muted">{v.status === 'done' ? `Done ${v.done_at ? dayWords(v.done_at.slice(0, 10)) : ''}${v.odometer_km ? `, ${v.odometer_km.toLocaleString('en-CA')} km` : ''}${v.damage_found ? ', damage found' : ''}`
                    : v.status === 'skipped' ? `Skipped: ${v.closed_reason ?? ''}` : `${v.time_words} (${dueIn(v.due_on, q.today)})`}</span>
                </span>
                <span className="row" style={{ gap: 'var(--s-2)' }}>
                  <span className={`adm-b ${BUCKET_TONE[v.bucket]}`}>{BUCKETS.find(([x]) => x === v.bucket)?.[1]}</span>
                  <Link prefetch={false} className={`btn btn--sm ${v.status === 'done' || v.status === 'skipped' ? 'btn--ghost' : 'btn--primary'}`} href={`${base}/check-ins/${v.id}`} data-testid="checkin-open" data-guide="checkin-open">{v.status === 'done' || v.status === 'skipped' ? 'View' : 'Do the visit'}</Link>
                </span>
              </li>)}</CarItems>}
            </ul>)}
        </Card></PhoneWork></PhoneSlot>
      ))}
      </PhoneOrder>
      {!tab && q.upcoming.length > 0 && (
        <PhoneWork title="Coming up" count={q.upcoming.length} grouped testId="checkin-upcoming" cars={carRefs(q.upcoming)} rows={q.upcoming.map((u) => ({ id: u.booking_id, icon: 'calendar', title: u.vehicle_name, sub: `${u.renter_name ?? 'Renter'} \u00b7 ${u.booking_number}`, note: WHY_WORDS[u.why].replace(/^./, (c) => c.toUpperCase()), right: dayWords(u.next_on) }))}>
        <Card title={`Coming up (${q.upcoming.length})`} testId="checkin-upcoming">
          <CarBar rows={q.upcoming} /><ul className="ci-list">{/* order: the next visit first */ <CarItems rows={q.upcoming}>{(u) => (
            <li key={u.booking_id} className="ci-row"><span className="small"><b>{u.vehicle_name}</b>, {u.renter_name ?? 'Renter'}, booking {u.booking_number}: around {dayWords(u.next_on)} ({WHY_WORDS[u.why]})</span></li>)}</CarItems>}
          </ul>
        </Card></PhoneWork>
      )}
    </div>
  );
}
