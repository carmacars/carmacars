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

/** The filter names of a GET form being sent: each filled field that is not hidden (a hidden field carries the page's tab). */
export function formFilters(fields: Iterable<unknown>): string[] {
  const out = new Set<string>();
  for (const x of fields) {
    const el = x as { name?: string; type?: string; value?: string; checked?: boolean; disabled?: boolean };
    if (!el.name || el.disabled || el.type === 'hidden' || el.type === 'submit' || el.type === 'button') continue;
    if ((el.type === 'checkbox' || el.type === 'radio') && !el.checked) continue;
    if (!String(el.value ?? '').trim()) continue;
    out.add(el.name.toLowerCase().replace(/[^a-z0-9_.-]/g, '-').slice(0, 40));
  }
  return [...out].slice(0, 8);
}
