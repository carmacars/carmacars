// r43: one sort for every list of people and records. Pure, shared by the Table, the pages that order in SQL, and the unit
// tests. REQ-1336: a list opens newest first; the address wins (?sort=), then the person's saved choice (list_sorts).
// 'priority' is the lead list's own order in SQL; 'usual' is the order of a list that opens by urgency or time.
export type SortKey = 'newest' | 'oldest' | 'active' | 'az' | 'priority' | 'usual';
export const SORT_KEYS: readonly SortKey[] = ['newest', 'oldest', 'active', 'az', 'priority', 'usual'];
export const SORT_LABEL: Record<SortKey, string> = { newest: 'Newest first', oldest: 'Oldest first', active: 'Recently active', az: 'A to Z', priority: 'Hottest first', usual: 'Usual order' };

/** The ?sort= value as a sort, or null (anything else is ignored). */
export function parseSort(v: string | null | undefined): SortKey | null {
  return SORT_KEYS.includes(v as SortKey) ? (v as SortKey) : null;
}

// ?sort= holds a sort for the whole page ("oldest", as links write it) or one for a list ("oldest.payments"), several
// joined by "_": a page with three lists sorts each on its own.
const entries = (v: string | null | undefined) => (v ?? '').split('_').filter(Boolean).map((x) => { const [s, l] = x.split('.'); return { sort: parseSort(s), list: l ?? null }; });

/** The sort the address asks of a list: its own entry first, then the page's. */
export function addressSort(v: string | null | undefined, list: string | null): SortKey | null {
  const all = entries(v);
  return all.find((e) => e.sort && e.list === list)?.sort ?? all.find((e) => e.sort && !e.list)?.sort ?? null;
}

/** The ?sort= value with one list's sort changed; the other lists keep theirs. */
export function withSort(v: string | null | undefined, list: string, sort: SortKey): string {
  return [...entries(v).filter((e) => e.sort && e.list !== list).map((e) => (e.list ? `${e.sort}.${e.list}` : e.sort!)), `${sort}.${list}`].join('_');
}

export type SavedSorts = Partial<Record<string, SortKey>>;
/** The sort a list is shown in: the address, else the person's saved choice, else the default; only a sort the list offers. */
export function resolveSort(address: string | null | undefined, saved: SavedSorts, list: string, options: readonly SortKey[], def: SortKey): SortKey {
  const ok = (s: SortKey | null | undefined): SortKey | null => (s && options.includes(s) ? s : null);
  return ok(addressSort(address, list)) ?? ok(saved[list]) ?? def;
}

/** The first field of a row that names when it began / when it was last active / what it is called. */
export const CREATED_KEYS = ['created_at', 'joined_at', 'applied_at', 'submitted_at', 'requested_at', 'first_seen_at', 'added_at', 'invited_at', 'started_at', 'asked_at', 'sent_at', 'signed_at', 'since'] as const;
export const ACTIVE_KEYS = ['last_active_at', 'last_activity_at', 'last_sign_in_at', 'last_seen_at', 'last_contact_at', 'last_message_at', 'updated_at', 'last_at'] as const;
export const NAME_KEYS = ['full_name', 'legal_name', 'name', 'title', 'label', 'company', 'vehicle_name', 'car', 'email'] as const;

export interface SortFields { created: string | null; active: string | null; name: string | null }

const has = (r: Record<string, unknown>, k: string) => r[k] !== undefined && r[k] !== null && r[k] !== '';

/** Which fields the rows can be sorted by (the first key that any row carries). */
export function sortFields(rows: ReadonlyArray<Record<string, unknown>>): SortFields {
  const pick = (keys: readonly string[]) => keys.find((k) => rows.some((r) => has(r, k))) ?? null;
  return { created: pick(CREATED_KEYS), active: pick(ACTIVE_KEYS), name: pick(NAME_KEYS) };
}

/** The fields of a named list: its own date (src/lib/lists.ts) when the rows carry it, the usual ones otherwise. */
export function listFields(rows: ReadonlyArray<Record<string, unknown>>, by: string): SortFields {
  const f = sortFields(rows);
  return rows.some((r) => has(r, by)) ? { ...f, created: by } : f;
}

/** The sorts a list offers: Newest/Oldest need a start time (or an activity time), Recently active an activity time, A to Z a name. */
export function sortOptions(f: SortFields): SortKey[] {
  const out: SortKey[] = [];
  if (f.created || f.active) out.push('newest', 'oldest');
  if (f.active) out.push('active');
  if (f.name && out.length) out.push('az');
  return out;
}

export interface SortValues { c: number | null; a: number | null; n: string | null }
const time = (v: unknown): number | null => {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v.length === 10 ? `${v}T12:00:00Z` : v);
  return Number.isNaN(t) ? null : t;
};
/** One row's sort values (numbers and a lowercase name, safe to pass to the browser). */
export function valuesOf(r: Record<string, unknown>, f: SortFields): SortValues {
  const c = time(f.created ? r[f.created] : null) ?? time(f.active ? r[f.active] : null);
  const a = time(f.active ? r[f.active] : null) ?? time(f.created ? r[f.created] : null);
  const nv = f.name ? r[f.name] : null;
  return { c, a, n: nv === null || nv === undefined || nv === '' ? null : String(nv).toLowerCase() };
}

/** Order items by a sort; rows without the value go last; ties keep their order. */
export function sortItems<T>(items: readonly T[], sort: SortKey | null, get: (x: T) => SortValues): T[] {
  if (!sort || sort === 'usual' || sort === 'priority') return [...items]; // the order the server gave
  const idx = new Map(items.map((x, i) => [x, i] as const));
  const cmp = (a: T, b: T): number => {
    if (sort === 'az') {
      const x = get(a).n, y = get(b).n;
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return x.localeCompare(y, 'en', { numeric: true, sensitivity: 'base' });
    }
    const k = sort === 'active' ? 'a' : 'c';
    const x = get(a)[k], y = get(b)[k];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sort === 'oldest' ? x - y : y - x;
  };
  return [...items].sort((a, b) => cmp(a, b) || (idx.get(a)! - idx.get(b)!));
}

/** Sort plain rows by the fields they carry. */
export function sortRows<T extends object>(rows: readonly T[], sort: SortKey | null, f?: SortFields): T[] {
  const fields = f ?? sortFields(rows as ReadonlyArray<Record<string, unknown>>);
  return sortItems(rows, sort, (r) => valuesOf(r as Record<string, unknown>, fields));
}

/** Rows newest first by one date, for a short list drawn without a Sort control. */
export function newestFirst<T extends object>(rows: readonly T[], by: keyof T & string): T[] {
  return sortRows(rows, 'newest', { created: by, active: null, name: null });
}

/** For a list ordered in SQL: the column and direction a sort asks for (the columns this list has), newest first otherwise. */
export function sqlOrder(sort: SortKey, cols: { created: string; active?: string; name?: string }): { order: string; asc: boolean } {
  if (sort === 'az' && cols.name) return { order: cols.name, asc: true };
  if (sort === 'active' && cols.active) return { order: cols.active, asc: false };
  return { order: cols.created, asc: sort === 'oldest' };
}
