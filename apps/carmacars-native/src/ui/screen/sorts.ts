import { createContext, useContext } from 'react';
import { resolveSort, splitPath, type SavedSorts, type SortKey, type SortValues } from '@/ui/clients/common/rules';

// REQ-1336: the sort of a list (web/src/features/admin/SortTable.tsx): the address wins, then the person's saved choice, which
// the page's frame brings (SortPrefs), else the list's default. `keep` saves a choice.
export interface SortOf { list: string; options: SortKey[]; def: SortKey }
export const SortCtx = createContext<{ saved: SavedSorts; keep: (list: string, sort: SortKey) => void }>({ saved: {}, keep: () => undefined });
export function useSortOf(path: string): (of: SortOf) => SortKey {
  const { saved } = useContext(SortCtx);
  return ({ list, options, def }) => resolveSort(splitPath(path).q.get('sort'), saved, list, options ?? [], def);
}
export type SortedItem = { k: string; v: SortValues; node?: unknown };
