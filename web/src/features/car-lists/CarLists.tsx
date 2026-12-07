'use client';
import Link from '@/components/Link';
import { COMPARE } from '@/features/site-pages/seo-copy';
import { CarCard } from '@/components/CarCard';
import { money } from '@/lib/format';
import type { CarRow } from '@/lib/types';
import { pick } from './store';
import { useCarList } from './use-list';

// The shared pages of the three lists (REQ-658): /saved (Saved, then Recently viewed) and /compare (up to 4 side by side).
// The server sends the fleet; this browser's lists choose from it.
type Props = { cars: CarRow[]; labels: Record<string, string> };

function Empty({ text }: { text: string }) {
  return <p className="muted" data-testid="list-empty">{text} <Link className="link" href="/cars">See the fleet</Link></p>;
}

function Grid({ cars, labels }: Props) {
  return (
    <ul className="fleet-grid">
      {cars.map((c) => <li key={c.slug}><CarCard c={c} labels={labels} tag="h3" /></li>)}
    </ul>
  );
}

export function SavedCars({ cars, labels }: Props) {
  const saved = useCarList('saved');
  const recent = useCarList('recent');
  const s = pick(cars, saved.list), r = pick(cars, recent.list).filter((c) => !saved.list.includes(c.slug));
  return (
    <div className="stack" data-testid="saved-cars">
      <section aria-labelledby="h-saved" className="stack">
        <h2 className="d3" id="h-saved">Saved cars</h2>
        {s.length ? <Grid cars={s} labels={labels} /> : <Empty text="Tap Save on a car to keep it here. It stays on this device." />}
        {s.length > 0 && <p><button type="button" className="btn btn--quiet" onClick={saved.clear}>Clear saved cars</button></p>}
      </section>
      <section aria-labelledby="h-recent" className="stack">
        <h2 className="d3" id="h-recent">Recently viewed</h2>
        {r.length ? <Grid cars={r} labels={labels} /> : <Empty text="Cars you open show up here." />}
      </section>
    </div>
  );
}

const ROWS: Array<[string, (c: CarRow, l: Record<string, string>) => string]> = [
  ['Price a day', (c) => money(c.daily_rate_cents)],
  ['Weekend rate', (c) => money(c.weekend_rate_cents)],
  ['Weekly rate', (c) => money(c.weekly_rate_cents)],
  ['Deposit', (c) => money(c.deposit_cents)],
  ['Type', (c, l) => c.classes.map((k) => l[k] ?? k).join(', ')],
  ['Seats', (c) => (c.seats ? String(c.seats) : 'n/a')],
  ['Gearbox', (c) => c.transmission ?? 'n/a'],
  ['Kilometres a day', (c) => String(c.km_allowance_per_day)],
  ['Insurance included', (c) => (c.insurance_included ? 'Yes' : 'No')]
];

export function CompareCars({ cars, labels }: Props) {
  const cmp = useCarList('compare');
  const cs = pick(cars, cmp.list);
  if (!cs.length) return <div data-testid="compare-cars"><Empty text={COMPARE.empty} /></div>;
  return (
    <div className="stack" data-testid="compare-cars">
      <div className="compare-scroll">
        <table className="compare-table">
          <thead>
            <tr><td></td>{cs.map((c) => (
              <th scope="col" key={c.slug}>
                <Link prefetch={false} href={`/cars/${c.slug}`}>{c.make} {c.model}</Link>
                <span className="small muted">{[c.year, c.trim].filter(Boolean).join(' ')}</span>
                <button type="button" className="link small" onClick={() => cmp.flip(c.slug)}>{COMPARE.takeOut}<span className="vh"> {c.make} {c.model}</span></button>
              </th>))}</tr>
          </thead>
          <tbody>{ROWS.map(([label, f]) => <tr key={label}><th scope="row">{label}</th>{cs.map((c) => <td key={c.slug}>{f(c, labels)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p><button type="button" className="btn btn--quiet" onClick={cmp.clear}>{COMPARE.clear}</button></p>
    </div>
  );
}

/** A thin bar on the fleet: how many cars are saved and in compare, with the way to each. Draws nothing until there is one. */
export function ListsBar() {
  const saved = useCarList('saved'), cmp = useCarList('compare');
  if (!saved.list.length && !cmp.list.length) return null;
  return (
    <div className="lists-bar" data-testid="lists-bar" role="region" aria-label="Your saved and compared cars">
      <div className="wrap lists-bar__in">
        {saved.list.length > 0 && <Link prefetch={false} className="btn btn--ghost" href="/saved">Saved ({saved.list.length})</Link>}
        {cmp.list.length > 0 && <Link prefetch={false} className="btn btn--primary" href="/compare">Compare ({cmp.list.length})</Link>}
      </div>
    </div>
  );
}
