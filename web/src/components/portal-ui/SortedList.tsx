import type { ReactNode } from 'react';
import { CarRows, SortedRows, SortSelect } from '@/features/admin/SortTable';
import { CarFilterBar } from '@/features/car-picker/CarFilter';
import { carRefs } from '@/features/car-picker/model';
import { LISTS, type ListId } from '@/lib/lists';
import { listFields, sortOptions, sortRows, valuesOf } from '@/lib/sort';

// REQ-1336: a list that is not a Table (cards, rows of links, a renter's trips): newest first by the list's date
// (src/lib/lists.ts), with the same Sort control and the same remembered choice as a Table.
// `order`: the list opens in the order the page gives (what is due first), said in words; the control still offers the others.
type Rows<T> = { list: ListId; rows: readonly T[]; order?: string };
type Fold = { /** the first few rows, the rest behind More */ fold?: number; foldId?: string };
const optionsOf = <T extends object>({ list, rows, order }: Rows<T>) => {
  const fields = listFields(rows as ReadonlyArray<Record<string, unknown>>, LISTS[list]);
  const dated = rows.length > 1 ? sortOptions(fields) : [];
  return { fields, options: dated.length && order ? ['usual' as const, ...dated] : dated, def: order ? 'usual' as const : 'newest' as const };
};

/** The control alone, for a list whose rows sit deeper in the page than the control may (a table body). */
export function SortBar<T extends object>(p: Rows<T>) {
  const { options, def } = optionsOf(p);
  const cars = carRefs(p.rows);
  return options.length || cars ? <div className="adm-sortbar">{cars && <CarFilterBar refs={cars} />}{options.length > 0 && <SortSelect list={p.list} options={options} def={def} />}</div> : null;
}

/** The rows alone, in the chosen order. `children` draws one row, with its key. */
export function SortedItems<T extends object>({ children, fold, foldId, ...p }: Rows<T> & Fold & { children: (r: T, i: number) => ReactNode }) {
  const { fields, options, def } = optionsOf(p);
  if (!options.length) return <CarItems rows={p.rows} fold={fold} foldId={foldId}>{children}</CarItems>;
  const rows = sortRows(p.rows, def, fields);
  return <SortedRows list={p.list} options={options} def={def} fold={fold} foldId={foldId} cars={carRefs(rows)} values={rows.map((r) => valuesOf(r as Record<string, unknown>, fields))}>{rows.map((r, i) => children(r, i))}</SortedRows>;
}

/** REQ-1356: the car filter above rows that keep their own order (cards, a schedule, a queue) and are not a Table. */
export function CarBar<T extends object>({ rows }: { rows: readonly T[] }) {
  const cars = carRefs(rows);
  return cars ? <div className="adm-sortbar"><CarFilterBar refs={cars} /></div> : null;
}
/** Those rows, without the ones the car filter leaves out. `max`: the list shows only the first few that pass. */
export function CarItems<T extends object>({ rows, max, fold, foldId, children }: { rows: readonly T[]; max?: number; children: (r: T, i: number) => ReactNode } & Fold) {
  const cars = carRefs(rows);
  const drawn = (cars ? rows : rows.slice(0, max)).map((r, i) => children(r, i));
  return cars || (fold !== undefined && rows.length > fold) ? <CarRows cars={cars} max={max} fold={fold} foldId={foldId}>{drawn}</CarRows> : <>{drawn}</>;
}
