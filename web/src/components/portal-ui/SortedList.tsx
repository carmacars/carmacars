import type { ReactNode } from 'react';
import { SortedRows, SortSelect } from '@/features/admin/SortTable';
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
  return options.length ? <div className="adm-sortbar"><SortSelect list={p.list} options={options} def="newest" /></div> : null;
}

/** The rows alone, in the chosen order. `children` draws one row, with its key. */
export function SortedItems<T extends object>({ children, ...p }: Rows<T> & { children: (r: T, i: number) => ReactNode }) {
  const { fields, options } = optionsOf(p);
  if (!options.length) return <>{p.rows.map((r, i) => children(r, i))}</>;
  const rows = sortRows(p.rows, 'newest', fields);
  return <SortedRows list={p.list} options={options} def="newest" values={rows.map((r) => valuesOf(r as Record<string, unknown>, fields))}>{rows.map((r, i) => children(r, i))}</SortedRows>;
}
