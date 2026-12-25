import Link from '@/components/Link';
import { money } from '@/lib/format';
import { onePerModel } from '@/features/vin/car-identity';

type Car = { slug: string; make: string; model: string };

/** Every car at one amount (the deposit, the delivery fee): one line per amount, the models on a tap; a short list stands open. */
export function CarsByAmount({ label, rows, none = 'None right now' }: { label: string; rows: { cents: number; cars: Car[] }[]; none?: string }) {
  return (
    <div className="faq" role="group" aria-label={label}>
      {rows.map(({ cents, cars }) => {
        const models = onePerModel(cars);
        return (
          <details key={cents} open={models.length <= 6}>
            <summary><span><span className="num">{money(cents)}</span> <span className="small muted">{models.length ? `${models.length} ${models.length === 1 ? 'model' : 'models'}` : none}</span></span></summary>
            {models.length > 0 && <p className="faq__a">{models.map((c, i) => <span key={c.slug}>{i > 0 && ', '}<Link className="link" href={`/cars/${c.slug}`}>{c.make} {c.model}</Link></span>)}</p>}
          </details>);
      })}
    </div>);
}
