// REQ-453: filter use counts. Pure: the recorder (RememberFilters), the report page and the unit test share it.
export interface FilterUse { list: string; filter: string; uses: number; days: number }

/** The filter names whose value is new since `last` (a filter applied now), values never leave the browser. */
export function newlyUsed(names: string[], current: (n: string) => string | null, last: Record<string, string>): string[] {
  return names.filter((n) => { const v = current(n); return !!v && last[n] !== v; });
}

/** The report rows, most used first, then by list and filter. */
export function filterUseRows(rows: readonly FilterUse[]): FilterUse[] {
  return [...rows].sort((a, b) => b.uses - a.uses || a.list.localeCompare(b.list) || a.filter.localeCompare(b.filter));
}
