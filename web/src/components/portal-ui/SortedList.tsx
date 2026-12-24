import type { ReactNode } from 'react';
import { CarRows, SortedRows, SortSelect } from '@/features/admin/SortTable';
import { CarFilterBar } from '@/features/car-picker/CarFilter';
import { carRefs } from '@/features/car-picker/model';
import { LISTS, type ListId } from '@/lib/lists';
import { listFields, sortOptions, sortRows, valuesOf } from '@/lib/sort';

// REQ-1336: a list that is not a Table (cards, rows of links, a renter's trips): newest first by the list's date
// (src/lib/lists.ts), with the same Sort control and the same remembered choice as a Table.
type Rows<T> = { list: ListId; rows: readonly T[] };
const optionsOf = <T extends object>({ list, rows }: Rows<T>) => {
  const fields = listFields(rows as ReadonlyArray<Record<string, unknown>>, LISTS[list]);
  return { fields, options: rows.length > 1 ? sortOptions(fields) : [] };
};

/** The control alone, for a list whose rows sit deeper in the page than the control may (a table body). */
export function SortBar<T extends object>(p: Rows<T>) {
  const { options } = optionsOf(p);
  const cars = carRefs(p.rows);
  return options.length || cars ? <div className="adm-sortbar">{cars && <CarFilterBar refs={cars} />}{options.length > 0 && <SortSelect list={p.list} options={options} def="newest" />}</div> : null;
}

/** The rows alone, in the chosen order. `children` draws one row, with its key. */
export function SortedItems<T extends object>({ children, ...p }: Rows<T> & { children: (r: T, i: number) => ReactNode }) {
  const { fields, options } = optionsOf(p);
  if (!options.length) return <CarItems rows={p.rows}>{children}</CarItems>;
  const rows = sortRows(p.rows, 'newest', fields);
  return <SortedRows list={p.list} options={options} def="newest" cars={carRefs(rows)} values={rows.map((r) => valuesOf(r as Record<string, unknown>, fields))}>{rows.map((r, i) => children(r, i))}</SortedRows>;
}

/** REQ-1356: the car filter above rows that keep their own order (cards, a schedule, a queue) and are not a Table. */
export function CarBar<T extends object>({ rows }: { rows: readonly T[] }) {
  const cars = carRefs(rows);
  return cars ? <div className="adm-sortbar"><CarFilterBar refs={cars} /></div> : null;
}
/** Those rows, without the ones the car filter leaves out. `max`: the list shows only the first few that pass. */
export function CarItems<T extends object>({ rows, max, children }: { rows: readonly T[]; max?: number; children: (r: T, i: number) => ReactNode }) {
  const cars = carRefs(rows);
  const drawn = (cars ? rows : rows.slice(0, max)).map((r, i) => children(r, i));
  return cars ? <CarRows cars={cars} max={max}>{drawn}</CarRows> : <>{drawn}</>;
}
