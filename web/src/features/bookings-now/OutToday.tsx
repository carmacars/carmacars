'use client';
import './bookings-now.css';
import Link from '@/components/Link';
import { useMemo } from 'react';
import { CarFilterBar, useCarFilter } from '@/features/car-picker/CarFilter';
import { LiveLine, useLive } from './live';
import { MarkPickedUp } from './MarkPickedUp';
import { CarLine, Chip, Time, Who } from './parts';
import { countdown, KIND, when } from './model';
import { todayGroups, todayNeeds, type Today, type TodayRow } from './today';

// Bookings > Going out today (REQ-1361): every car leaving today, booked or still on an offer, in one list: the time and the
// place, the renter with Call and Text, who hands it over, and what it still needs. Late ones first. Live, as Now is.
export function OutToday({ initial, at, src, base, jobs }: { initial: Today | null; at: number; src: string; base: string | null; /** the page that assigns a field job */ jobs: string | null }) {
  const { data, now, err } = useLive(src, initial, at);
  // REQ-1356: the car filter, over every group
  const ids = useMemo(() => (data?.rows ?? []).map((r) => r.car.id), [data]);
  const { keeps } = useCarFilter(ids);
  if (!data) return <p className="bn-empty" role="alert">{err || 'Loading today...'}</p>;
  const shown = data.rows.filter((_, i) => keeps(i));
  return (
    <div className="bn" data-testid="out-today">
      <div className="bn-bar"><LiveLine err={err} now={now} /></div>
      <CarFilterBar refs={ids} local />
      {!shown.length && <p className="bn-none" data-testid="out-today-empty">{data.rows.length ? 'No car matches the filter.' : 'No car goes out today.'}</p>}
      {todayGroups(shown).map(([g, rows]) => (
        <section key={g} className="bn-sec" aria-labelledby={`ot-${g.replace(' ', '-')}`} data-testid={`out-today-${g.replace(' ', '-').toLowerCase()}`}>
          <header className="bn-sec__head"><h2 id={`ot-${g.replace(' ', '-')}`} className={g === 'Late' ? 'bn-red' : undefined}>{g} <span className="bn-count">{rows.length}</span></h2></header>
          <ul className="bn-rows bn-rows--today">{/* order: the next pickup first */ /* cars: filtered above */ rows.map((r) => <TodayItem key={r.booking_id} r={r} now={now} full={data.scope === 'full'} base={base} jobs={jobs} />)}</ul>
        </section>))}
    </div>
  );
}

function TodayItem({ r, now, full, base, jobs }: { r: TodayRow; now: number; full: boolean; base: string | null; jobs: string | null }) {
  const c = countdown(r.at, now);
  const booked = r.status === 'confirmed' || r.status === 'pending_payment';
  return (
    <li className={`bn-row bn-row--go${r.late ? ' is-late' : ''}`} data-testid={`out-today-row-${r.number}`}>
      <Time big={when(r.gone ? r.gone_at ?? r.at : r.at, now).replace('Today ', '')} small={r.gone ? 'picked up' : c.text} late={r.late} />
      <CarLine car={r.car} number={r.number} href={base ? `${base}/bookings/${encodeURIComponent(r.number)}` : null} compact />
      <Who r={r.renter} booking={r.number} />
      <span className="bn-sub">{[KIND[r.pickup_kind] ?? 'Pickup', r.place].filter(Boolean).join(': ')}</span>
      {!r.gone && <ul className="bn-ready" aria-label={`${r.number}: what is left`}>
        {r.assigned ? <li><Chip>{r.assigned}</Chip></li> : r.needs.includes('nobody') ? <li><Chip tone="red">Nobody assigned</Chip></li> : null}
        {todayNeeds(r).map((x) => <li key={x.word}><Chip tone={x.tone}>{x.word}</Chip></li>)}
        {booked && !r.needs.length && <li><Chip tone="ok">Ready</Chip></li>}
      </ul>}
      {!r.gone && full && base && booked && <span className="bn-row__acts">
        {r.late && r.status === 'confirmed' && <MarkPickedUp booking={r.booking_id} number={r.number} at={r.at} refresh={[`${base}/bookings`]} />}
        {jobs && r.needs.includes('nobody') && <Link prefetch={false} className="btn btn--ghost btn--sm" href={r.job_id ? `${jobs}?job=${r.job_id}` : jobs} data-testid={`out-today-assign-${r.number}`}>Assign</Link>}
      </span>}
    </li>
  );
}
