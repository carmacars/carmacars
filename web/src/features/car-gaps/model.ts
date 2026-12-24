// REQ-1300: the list of cars with something missing (7453 app.car_gaps), its filter and its words. Pure.
export type GapKey = 'value' | 'seats' | 'plate' | 'photos' | 'rate' | 'terms';
export interface GapRow { vehicle_id: string; name: string; plate: string | null; published: boolean; gaps: GapKey[] }
const LABEL: Record<GapKey, string> = { value: 'Value', seats: 'Seats', plate: 'Plate', photos: 'Photos', rate: 'Rate', terms: 'Owner terms' };
/** What is not typed on the line: it is set on the car's page. */
export const linkWords = { photos: 'real photos', rate: 'rate card', terms: 'owner terms' } as const;

/** The chips: All, then each kind some car misses. */
export function gapCounts(rows: readonly GapRow[]): Array<[GapKey | 'all', string, number]> {
  const n = (k: GapKey) => rows.filter((r) => r.gaps.includes(k)).length;
  return [['all', 'All', rows.length], ...(Object.keys(LABEL) as GapKey[]).filter((k) => n(k) > 0).map((k): [GapKey, string, number] => [k, LABEL[k], n(k)])];
}
/** The cars missing one thing (or anything). */
export function gapsOf(rows: readonly GapRow[], show: string | undefined): { kind: GapKey | 'all'; list: GapRow[] } {
  const kind = show && show in LABEL ? (show as GapKey) : 'all';
  return { kind, list: rows.filter((r) => kind === 'all' || r.gaps.includes(kind)) };
}
