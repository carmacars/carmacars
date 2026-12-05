// REQ-611 and REQ-708 (Dec 4, the partner's edit 12 and the owner): the Team list shows current staff and live approvals
// first. Inactive staff, previous hires and the automated verify accounts are hidden until "Show previous hires and
// inactive" is ticked; a search finds anyone by name, email, function or role, hidden or not.
export type StaffListRow = { id: string; full_name?: string | null; email?: string | null; status?: string | null; roles?: string[] | null; profile?: Record<string, unknown> | null };

const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9@. +-]/g, '').trim();

/** The automated verification accounts are not people (the verify workflow signs in with one). */
export function isVerifyAccount(r: Pick<StaffListRow, 'email'>): boolean {
  return /(^|[.+_-])verify([.+_@-]|$)/i.test(String(r.email ?? ''));
}

export function filterStaff<T extends StaffListRow>(rows: T[], o: { q?: string; all?: boolean; waiting?: Set<string> }, words?: (r: T) => string): T[] {
  const q = norm(o.q);
  return rows.filter((r) => {
    if (q) return [r.full_name, r.email, ...(r.roles ?? []), words?.(r)].some((x) => norm(x).includes(q));
    if (o.all) return true;
    if (o.waiting?.has(r.id)) return true;
    return r.status === 'active' && !isVerifyAccount(r);
  });
}

/** How many rows the default view hides (shown beside the tick box). */
export function hiddenCount<T extends StaffListRow>(rows: T[], waiting?: Set<string>): number {
  return rows.length - filterStaff(rows, { waiting }).length;
}

/** REQ-611: the search works on the approvals section too (name or function). */
export function filterApprovals<T extends { name: string; functions?: string[] }>(rows: T[], q?: string, words?: (r: T) => string): T[] {
  const n = norm(q);
  return n ? rows.filter((r) => [r.name, ...(r.functions ?? []), words?.(r)].some((x) => norm(x).includes(n))) : rows;
}
