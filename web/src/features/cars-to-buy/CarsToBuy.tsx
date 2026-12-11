import Link from '@/components/Link';
import { Card, Table, Tiles } from '@/features/admin/ui';
import { rankCarTypes, rankClasses, type CarsToBuyData, type Ranked, type Verdict } from './model';

// REQ-858: the page that says which cars to buy next, from every demand signal the system holds (6330 cars_to_buy).
// The same page for Admin, Fleet and Growth.
const LABEL: Record<Verdict, string> = { buy: 'Buy more', hold: 'Hold', pass: 'Do not buy', few: 'Too little data' };
const DAYS = [30, 90, 180, 365];
const words = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

const cols = (first: string, name: (r: Ranked) => string) => [
  { key: 'name', label: first, className: 'wrap', render: (r: Ranked) => name(r) },
  { key: 'verdict', label: 'Advice', render: (r: Ranked) => <b>{LABEL[r.verdict]}</b> },
  { key: 'cars', label: 'Cars held', num: true }, { key: 'views', label: 'Views', num: true }, { key: 'requests', label: 'Requests', num: true },
  { key: 'offers', label: 'Offers', num: true }, { key: 'bookings', label: 'Bookings', num: true }, { key: 'calls', label: 'Calls', num: true },
  { key: 'messages', label: 'Messages', num: true }, { key: 'emails', label: 'Emails', num: true }, { key: 'leads', label: 'Leads', num: true },
  { key: 'perCar', label: 'Demand per car', num: true, render: (r: Ranked) => r.perCar.toFixed(1) },
  { key: 'utilisation', label: 'Days rented', num: true, render: (r: Ranked) => `${Math.round(r.utilisation * 100)}%` },
  { key: 'reason', label: 'Why', className: 'wrap' }
];

export function CarsToBuy({ data, base }: { data: CarsToBuyData; base: '/admin' | '/staff' }) {
  const types = rankCarTypes(data.rows, data.days);
  const classes = rankClasses(data.rows, data.days);
  const buy = types.filter((t) => t.verdict === 'buy');
  const href = (d: number) => `${base === '/admin' ? '/admin/marketing' : '/staff'}/cars-to-buy?days=${d}`;
  return (
    <div className="stack" data-testid="cars-to-buy">
      <Tiles items={[
        { k: 'Buy more of', v: buy.length ? buy.slice(0, 3).map((t) => `${t.make} ${t.model}`).join(', ') : 'Nothing clear yet' },
        { k: 'Best class', v: classes[0] ? words(classes[0].make) : 'No data', sub: classes[0] ? LABEL[classes[0].verdict] : undefined },
        { k: 'Car types held', v: types.length }
      ]} />
      <p className="small" data-testid="cars-to-buy-days">Window: {DAYS.map((d, i) => <span key={d}>{i ? ' · ' : ''}{d === data.days ? <b>{d} days</b> : <Link prefetch={false} className="link" href={href(d)}>{d} days</Link>}</span>)}</p>
      <Card title="By class" testId="cars-to-buy-classes">
        <Table<Ranked> rows={classes} rowKey={(r) => r.class} empty="No cars in the fleet yet." cols={cols('Class', (r) => words(r.class))} />
      </Card>
      <Card title="By make and model" aside={<span className="small muted">best demand per car first</span>} testId="cars-to-buy-types">
        <Table<Ranked> rows={types} rowKey={(r) => `${r.make}|${r.model}`} empty="No cars in the fleet yet." cols={cols('Car', (r) => `${r.make} ${r.model}`)} />
        <p className="small muted">Demand adds views (1 point), requests (8), offers (10), bookings (15), calls (6), messages (4), emails (4) and leads (8) about cars of that type, then divides by the cars we hold. Buy more: rented 70% of days or more with demand at or above average, or demand per car 1.5 times the average with the cars rented at least 30% of days (views with few rentals point to price or photos). Do not buy: rented under 30% of days and demand per car under half the average. Leads count when the vehicle named on the contact form matches the make and model.</p>
      </Card>
    </div>
  );
}
