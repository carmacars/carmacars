import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { forgetLoaded, useApp, useLoad } from '@/app-state';
import { usePortalAct } from '@/api/portal';
import { Picker } from '@/ui/clients/common/parts';
import { resolveSort, SORT_LABEL, type SavedSorts, type SortKey } from '@/ui/clients/common/rules';
import { space } from '@/theme';
import { Button } from '@/ui/kit';
import { LISTS, type ListId } from '../../../../web/src/lib/lists.ts';
import { listFields, sortOptions, sortRows } from '../../../../web/src/lib/sort.ts';

// REQ-1336: a list of the app's own screens: newest first by the list's date (web/src/lib/lists.ts), with the Sort control and
// the person's saved choice of the website (list_sorts), so one choice serves both. A page drawn from the website's own tree
// has its own (src/ui/screen/sorts.ts).

/** The sort of one list and its setter, which saves the choice for the person. */
export function useListSort(list: ListId, options: readonly SortKey[], def: SortKey = 'newest'): [SortKey, (s: SortKey) => void] {
  const { session } = useApp();
  const act = usePortalAct();
  const saved = useLoad<SavedSorts>(session ? 'list-sorts' : null, () => act<SavedSorts>('fn', 'settings.listSorts'));
  const [mine, setMine] = useState<SortKey | null>(null);
  const set = (s: SortKey) => {
    setMine(s);
    void act('fn', 'settings.saveListSort', { list, sort: s }).then(() => forgetLoaded('list-sorts')).catch(() => undefined);
  };
  return [mine ?? resolveSort(null, saved.data ?? {}, list, options, def), set];
}

export function SortPick({ value, options, onChange }: { value: SortKey; options: readonly SortKey[]; onChange: (s: SortKey) => void }) {
  return <View style={{ marginBottom: space.md }}><Picker label="Sort" value={value} options={options.map((o) => [o, SORT_LABEL[o]])} onChange={(v) => onChange(v as SortKey)} testID="sort-select" compact /></View>;
}

export function SortedList<T extends object>({ list, rows, order = false, fold, foldId, children }: { list: ListId; rows: readonly T[]; /** opens in the order the rows came (what is due first); the control offers the others */ order?: boolean;
  /** the first few rows, the rest behind More */ fold?: number; foldId?: string; children: (r: T, i: number) => ReactNode }) {
  const fields = listFields(rows as ReadonlyArray<Record<string, unknown>>, LISTS[list]);
  const dated = rows.length > 1 ? sortOptions(fields) : [];
  const options: SortKey[] = dated.length && order ? ['usual', ...dated] : dated;
  const [sort, set] = useListSort(list, options, order ? 'usual' : 'newest');
  const [all, setAll] = useState(false);
  const cut = fold !== undefined && !all && rows.length > fold;
  return (
    <>
      {options.length ? <SortPick value={sort} options={options} onChange={set} /> : null}
      {sortRows(rows, sort, fields).slice(0, cut ? fold : undefined).map((r, i) => children(r, i))}
      {cut ? <Button label={`${rows.length - fold!} more`} variant="ghost" size="sm" onPress={() => setAll(true)} testID={foldId} /> : null}
    </>
  );
}
