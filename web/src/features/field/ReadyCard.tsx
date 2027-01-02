import Link from '@/components/Link';
import { IdMatch } from './IdMatch';
import { missingAtDoor, moneyLines } from './ready';
import type { FieldJob } from './types';

/** REQ-1367: the top of a check-in job. One answer, then only what is missing. */
export function ReadyCard({ j, id }: { j: FieldJob; id: string }) {
  const b = j.booking!;
  const match = j.id_check?.match === true;
  const missing = missingAtDoor(j.ready!, { match, stopped: j.id_stopped === true, unattended: b.unattended, tracker: Boolean(j.tracker.reporting || j.tracker.override) }, j.money);
  const money = moneyLines(j.money, j.ready!.deposit);
  const go = missing.length === 0;
  const href = { sign: `/staff/field/jobs/${id}/sign-now`, help: `/staff/field/help/${b.booking_number}` };
  return (
    <section className={`fd-go-card ${go ? 'is-go' : missing[0]?.key === 'stopped' ? 'is-stop' : 'is-wait'}`} aria-labelledby="go-t" data-testid="ready-card">
      <h2 className="fd-go-card__h" id="go-t" data-testid="ready-answer">{go ? 'Good to go' : 'Not yet'}</h2>
      {go && <p className="small">{match && j.id_check ? `ID matched by ${j.id_check.by}.` : 'Everything is in.'} Do the car photos, then hand over the keys.</p>}
      {!go && <ul className="fd-go-card__list">{missing.map((m) => (
        <li key={m.key} data-testid={`ready-missing-${m.key}`}>
          <p>{m.text}</p>
          {m.key === 'id' && <IdMatch job={id} booking={b.id} started={j.job.status === 'in_progress'} />}
          {/* REQ-235: once the check-in is started the deposit is taken on this screen (the ready check has cash and e-Transfer); the help page has the card hold only */}
          {m.key === 'deposit' && j.job.status === 'in_progress' && j.resolve ? <a className="btn btn--primary fd-wide" href="#fix-deposit" data-testid="ready-fix-deposit">{m.button}</a>
            : m.button && m.to && <Link prefetch={false} className="btn btn--primary fd-wide" href={href[m.to]} data-testid={`ready-fix-${m.key}`}>{m.button}</Link>}
        </li>))}
      </ul>}
      {money.length > 0 && <ul className="fd-go-card__money" data-testid="ready-money">{money.map((l) => <li key={l}>{l}</li>)}</ul>}
    </section>
  );
}
