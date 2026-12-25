import { useMemo, useState } from 'react';
import { usePortalAct } from '@/api/portal';
import { sortItems, type SavedSorts, type SortKey, type SortValues } from '@/ui/clients/common/rules';
import { useCarKeeps } from '@/ui/clients/common/car-filter';
import { Button } from '@/ui/kit';
import { registerClient } from '../../../registry';
import { Nodes } from '../../../render';
import { SortCtx, useSortOf, type SortOf } from '../../../sorts';
import type { SNode } from '../../../../../shared';

// REQ-1336: the person's saved sorts for the lists of a page, and the rows of a list that is not a table (web/src/features/admin/
// SortTable.tsx: SortPrefs, SortedRows). The control and a table's rows are in clients/common/misc.tsx and render.tsx.
function SortPrefs({ saved, partner, kids }: { saved: SavedSorts; partner?: { id: string; key: string }; kids?: SNode[] }) {
  const act = usePortalAct();
  const [mine, setMine] = useState<SavedSorts>({});
  const value = useMemo(() => ({
    saved: { ...saved, ...mine },
    keep: (list: string, sort: SortKey) => {
      setMine((m) => ({ ...m, [list]: sort }));
      void act('fn', 'settings.saveListSort', { list, sort, ...(partner ? { partner: partner.id, key: partner.key } : {}) }).catch(() => undefined);
    }
  }), [saved, mine, partner]); // eslint-disable-line react-hooks/exhaustive-deps
  return <SortCtx.Provider value={value}><Nodes nodes={kids} /></SortCtx.Provider>;
}
registerClient('features/admin/SortTable.tsx#SortPrefs', ({ p, kids }) => <SortPrefs saved={(p.saved ?? {}) as SavedSorts} partner={p.partner as { id: string; key: string } | undefined} kids={kids} />);

/** The first `fold` rows, the rest behind More, as the website (SortTable.tsx: Folded). */
function Folded({ rows, fold, foldId }: { rows: SNode[]; fold?: number | null; foldId?: string }) {
  const [all, setAll] = useState(false);
  if (fold == null || all || rows.length <= fold) return <Nodes nodes={rows} />;
  return <><Nodes nodes={rows.slice(0, fold)} /><Button label={`${rows.length - fold} more`} variant="ghost" size="sm" onPress={() => setAll(true)} testID={foldId} /></>;
}

function SortedRows({ p, kids, path }: { p: { values: SortValues[]; cars?: Array<string | null> | null; fold?: number; foldId?: string } & SortOf; kids?: SNode[]; path: string }) {
  const sort = useSortOf(path)(p);
  const keeps = useCarKeeps(path, p.cars ?? null);
  const rows = kids ?? [];
  // one node a row; anything else keeps the order the server gave (newest first)
  const shown = rows.length === p.values.length ? sortItems(p.values.map((v, i) => ({ v, i })).filter((x) => keeps(x.i)), sort, (x) => x.v).map(({ i }) => rows[i]!) : rows;
  return <Folded rows={shown} fold={p.fold} foldId={p.foldId} />;
}
registerClient('features/admin/SortTable.tsx#SortedRows', ({ p, kids, ctx }) => <SortedRows p={p as never} kids={kids} path={ctx.path} />);

// REQ-1356: rows that keep their own order, with only the car filter. A limit the page did not set arrives as null
function CarRows({ p, kids, path }: { p: { cars: Array<string | null> | null; max?: number | null; fold?: number | null; foldId?: string }; kids?: SNode[]; path: string }) {
  const keeps = useCarKeeps(path, p.cars);
  const rows = kids ?? [];
  return <Folded rows={(rows.length === p.cars?.length ? rows.filter((_, i) => keeps(i)) : rows).slice(0, p.max ?? undefined)} fold={p.fold} foldId={p.foldId} />;
}
registerClient('features/admin/SortTable.tsx#CarRows', ({ p, kids, ctx }) => <CarRows p={p as never} kids={kids} path={ctx.path} />);
