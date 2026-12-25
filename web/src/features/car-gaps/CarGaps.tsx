import './car-gaps.css';
import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import type { Field } from '@/features/admin/Act';
import { Card } from '@/features/admin/ui';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';
import { door } from '@/server/door';
import { gapCounts, gapsOf, linkWords, type GapRow, type GapKey } from './model';

// REQ-1300: the cars with something missing, filled in on the line: the value, the seats and the plate are typed here; photos,
// the rate and the owner's terms open where they are set. Data health counts the same cars (7453 app.car_gaps).
export async function CarGaps({ userId, aal, base, show }: { userId: string; aal?: 'aal1' | 'aal2' | null; base: '/admin' | '/staff'; show?: string }) {
  const rows = await door<GapRow[]>(userId, 'ops_read', 'car_gaps', {}, aal).catch(() => null);
  if (rows === null) return <p className="alert alert--error" role="alert"><span>The list did not load. Reload the page; if it stays empty, tell the office.</span></p>;
  const here = `${base}/car-gaps`;
  const { kind, list } = gapsOf(rows, show);
  const fields = (r: GapRow): Field[] => [
    ...(r.gaps.includes('value') ? [{ name: 'black_book_value_cents', label: 'Value', type: 'money' as const }] : []),
    ...(r.gaps.includes('seats') ? [{ name: 'seats', label: 'Seats', type: 'select' as const, options: [['', 'Choose'], ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), String(n)])] as Array<[string, string]> }] : []),
    ...(r.gaps.includes('plate') ? [{ name: 'plate', label: 'Plate' }] : [])];
  return (
    <div className="stack" data-testid="car-gaps">
      <nav className="row" aria-label="Show" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        {gapCounts(rows).map(([k, label, n]) => <Link key={k} prefetch={false} className={`btn btn--sm ${k === kind ? 'btn--primary' : 'btn--ghost'}`} href={k === 'all' ? here : `${here}?show=${k}`} aria-current={k === kind ? 'page' : undefined} data-testid={`gap-chip-${k}`}>{label} ({n})</Link>)}
      </nav>
      <Card title={list.length ? `${list.length} car${list.length === 1 ? '' : 's'}` : 'Nothing missing'} testId="car-gaps-list">
        {list.length ? <><CarBar rows={list} /><ul className="gaps"><CarItems rows={list}>{(r) => {
          const f = fields(r);
          const links = r.gaps.filter((g): g is Exclude<GapKey, 'value' | 'seats' | 'plate'> => g in linkWords);
          return (
            <li key={r.vehicle_id} className="gaps__row" data-testid={`gap-${r.vehicle_id}`}>
              <div className="gaps__car"><Link prefetch={false} className="link" href={`${base}/vehicles/${r.vehicle_id}`}>{r.name}</Link><span className="small muted">{r.plate ?? 'No plate'}{r.published ? '' : ' · not on the site'}</span></div>
              {links.length > 0 && <p className="small gaps__links">No {links.map((g) => linkWords[g]).join(', no ')}: <Link prefetch={false} className="link" href={`${base}/vehicles/${r.vehicle_id}`}>open the car</Link></p>}
              {f.length > 0 && <Act ops inline action="car_gaps_fill" payload={{ vehicle_id: r.vehicle_id }} label="Save" fields={f} refresh={[here]} testId={`gap-save-${r.vehicle_id}`} />}
            </li>);
        }}</CarItems></ul></> : <p className="small muted">Every car has its value, and every car on the site has its seats, plate, photos, rate and owner terms.</p>}
      </Card>
    </div>
  );
}
