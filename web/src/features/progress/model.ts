// REQ-530: the progress board's numbers and filters, pure for the unit test.
export interface Req { id: string; title: string; area: string; status: 'done' | 'in progress' | 'not started'; asked: string; done_when: string; reason: string; test: string }
export const STATUSES = ['done', 'in progress', 'not started'] as const;
export const STATUS_WORDS: Record<Req['status'], string> = { done: 'Done', 'in progress': 'In progress', 'not started': 'Not started' };

export function counts(rs: Req[]) {
  const c = { total: rs.length, done: 0, 'in progress': 0, 'not started': 0, noReason: 0 };
  for (const r of rs) { c[r.status]++; if (r.status !== 'done' && !r.reason) c.noReason++; }
  return { ...c, pct: rs.length ? Math.round((c.done / rs.length) * 100) : 0 };
}

export function areas(rs: Req[]): Array<{ area: string; total: number; done: number }> {
  const m = new Map<string, { area: string; total: number; done: number }>();
  for (const r of rs) { const a = m.get(r.area) ?? { area: r.area, total: 0, done: 0 }; a.total++; if (r.status === 'done') a.done++; m.set(r.area, a); }
  return [...m.values()];
}

export interface BoardFilter { status?: string; area?: string; q?: string; noReason?: boolean }
export function filter(rs: Req[], f: BoardFilter): Req[] {
  const q = (f.q ?? '').trim().toLowerCase();
  return rs.filter((r) => (!f.status || r.status === f.status) && (!f.area || r.area === f.area) && (!f.noReason || (r.status !== 'done' && !r.reason))
    && (!q || `${r.id} ${r.title} ${r.area}`.toLowerCase().includes(q)));
}
