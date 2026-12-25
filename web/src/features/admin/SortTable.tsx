'use client';
import { createContext, Fragment, Suspense, useContext, useMemo, useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCarFilter } from '@/features/car-picker/CarFilter';
import type { ListId } from '@/lib/lists';
import { resolveSort, sortItems, SORT_LABEL, withSort, type SavedSorts, type SortKey, type SortValues } from '@/lib/sort';

// r43: the sort of every table and list in the portals. The rows are drawn on the server (their cells are server-made); this
// reorders them. REQ-1336: a list opens newest first; the address wins (?sort=), then the person's saved choice, which the
// portal's frame reads on the server (SortPrefs), so nothing jumps after loading. Only the control below saves a choice.
export interface SortItem { k: string; v: SortValues; node: ReactNode }

const Prefs = createContext<{ saved: SavedSorts; keep: (list: ListId, sort: SortKey) => void }>({ saved: {}, keep: () => undefined });

/** The person's saved sorts, for the lists inside. `partner`: a referral partner's page (their link is their sign-in). */
export function SortPrefs({ saved, partner, children }: { saved: SavedSorts; partner?: { id: string; key: string }; children: ReactNode }) {
  const [mine, setMine] = useState<SavedSorts>({});
  const id = partner?.id, key = partner?.key;
  const value = useMemo(() => ({
    saved: { ...saved, ...mine },
    keep: (list: ListId, sort: SortKey) => {
      setMine((m) => ({ ...m, [list]: sort }));
      void fetch('/api/list-sort', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ list, sort, ...(id ? { partner: id, key } : {}) }), keepalive: true })
        .catch(() => undefined); // not saved: the address still holds the choice
    }
  }), [saved, mine, id, key]);
  return <Prefs.Provider value={value}>{children}</Prefs.Provider>;
}

/** REQ-1356: the car of each row, in the order the rows came; the car filter in the address keeps the ones it matches. */
type CarsOf = { cars?: Array<string | null> | null };
interface SortOf { list: ListId; options: SortKey[]; def: SortKey }
function useSort({ list, options, def }: SortOf): SortKey {
  return resolveSort(useSearchParams().get('sort'), useContext(Prefs).saved, list, options, def);
}

/** The rows a list keeps, the first `fold` of them until More is pressed. The rest counts what the sort and the car filter keep. */
function Folded({ rows, fold, foldId, cols }: { rows: ReactNode[]; fold?: number; foldId?: string; /** a table: the columns the button spans */ cols?: number }) {
  const [all, setAll] = useState(false);
  if (fold === undefined || all || rows.length <= fold) return <>{rows}</>;
  const more = <button type="button" className="btn btn--ghost btn--sm" onClick={() => setAll(true)} data-testid={foldId ?? 'table-show-all'}>{cols ? `Show all ${rows.length}` : `${rows.length - fold} more`}</button>;
  return <>{rows.slice(0, fold)}{cols ? <tr role="row"><td role="cell" colSpan={cols}>{more}</td></tr> : <li>{more}</li>}</>;
}

/** The rows in the chosen order (the portal pages are dynamic, so the server already reads ?sort= and the saved choice).
 *  They are the children, in the order the list opens in, one for each of `values`: an app build that does not know this part draws them so. */
export function SortedRows({ values, children, cars = null, fold, foldId, ...of }: { values: SortValues[]; children: ReactNode[]; fold?: number; foldId?: string } & CarsOf & SortOf) {
  const sort = useSort(of);
  const { keeps } = useCarFilter(cars);
  return <Folded fold={fold} foldId={foldId} rows={sortItems(values.map((v, i) => ({ v, i })).filter((x) => keeps(x.i)), sort, (x) => x.v).map(({ i }) => <Fragment key={i}>{children[i]}</Fragment>)} />;
}

/** R48: no Suspense boundary inside the tbody: with the pages streamed (loading.tsx), a boundary there completed into
 *  table rows that were gone ("Cannot read properties of null (reading 'parentNode')", the rows drawn twice). */
export function SortedBody({ items, cars = null, limit, cols, ...of }: { items: SortItem[]; /** rows shown before Show all */ limit?: number; cols?: number } & CarsOf & SortOf) {
  const sort = useSort(of);
  const { keeps } = useCarFilter(cars);
  return <tbody role="rowgroup"><Folded fold={limit} cols={cols ?? 1} rows={sortItems(items.filter((_, i) => keeps(i)), sort, (i) => i.v).map((i) => <Fragment key={i.k}>{i.node}</Fragment>)} /></tbody>;
}

function Select({ label, ...of }: SortOf & { label: string }) {
  const sp = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const { keep } = useContext(Prefs);
  const change = (v: SortKey) => {
    keep(of.list, v);
    const q = new URLSearchParams(sp.toString());
    q.set('sort', withSort(q.get('sort'), of.list, v));
    q.delete('page'); // another order starts at its first page
    router.replace(`${path}?${q.toString()}`, { scroll: false });
  };
  return (
    <label className="adm-sort small">
      <span className="muted">{label}</span>{' '}
      <select className="select select--sm" value={useSort(of)} onChange={(e) => change(e.target.value as SortKey)} data-testid="sort-select" data-list={of.list} aria-label={label}>
        {of.options.map((o) => <option key={o} value={o}>{SORT_LABEL[o]}</option>)}
      </select>
    </label>
  );
}

/** The sort control above a list: a select of the sorts the list offers. */
export function SortSelect({ label = 'Sort', ...of }: { label?: string } & SortOf) {
  if (!of.options.length) return null;
  return <Suspense fallback={null}><Select {...of} label={label} /></Suspense>;
}

/** REQ-1356: rows that keep their own order (cards, a schedule), with only the car filter. The rows are the children, one for
 *  each of `cars`; `max`: the list shows only the first few that pass; `fold`: the first few, the rest behind More. */
export function CarRows({ cars, max, fold, foldId, cols, children }: { cars: Array<string | null> | null; max?: number; fold?: number; foldId?: string; cols?: number; children: ReactNode[] }) {
  const { keeps } = useCarFilter(cars);
  return <Folded fold={fold} foldId={foldId} cols={cols} rows={children.filter((_, i) => keeps(i)).slice(0, max)} />;
}
