'use client';
// Lens for staff (REQ-1096, REQ-1097): the reads and actions of /api/staff/lens and their shapes. Admins, customer service and Sales.
export interface LensTotals { views: number; sessions: number; rage: number; dead: number; avg_depth: number; recorded: number }
export interface LensPageRow { path: string; label: string | null; device: 'phone' | 'tablet' | 'desktop'; views: number; rage: number; dead: number; avg_depth?: number; clicks?: number; has_copy: boolean }
export interface LensChannel { channel: string; label: string; group: 'ai' | 'search' | 'ads' | 'direct' | 'other'; sessions: number }
export interface LensOverview { days: number; totals: LensTotals; pages: LensPageRow[]; channels: LensChannel[]; sessions: number }
export interface LensRecRow { view: number; session: string; at: string; path: string; label: string | null; device: LensPageRow['device']; seconds: number; depth: number; rage: number; dead: number; who: string; city: string | null; channel: string }
export interface LensClickRow { k: 'c' | 'r' | 'd'; x: number; y: number; sel: string }
export interface LensRecording { view: number; path: string; label: string | null; device: LensPageRow['device']; vw: number; vh: number; doc_h: number; at: string; track: number[][]; clicks: LensClickRow[];
  others: Array<{ view: number; at: string; path: string; label: string | null; rage: number; dead: number }> }
export interface LensCopy { found?: boolean; html?: string | null; vw?: number; vh?: number; doc_h?: number; device?: LensPageRow['device']; at?: string }
export interface HeatCellRow { x: number; y: number; n: number; r: number; d: number }
export interface LensHeat { path: string; label: string | null; device: LensPageRow['device']; views: number; clicks: number; rage: number; dead: number; doc_h: number | null;
  cells: HeatCellRow[]; depth: number[]; targets: Array<{ sel: string; n: number; r: number; d: number }> }
export interface LensFrame { watching: boolean; waiting?: boolean; until?: string; seq?: number; at?: string; stale?: boolean; html?: string | null;
  pos?: { sx: number; sy: number; cx: number; cy: number; vw: number; vh: number; dh: number; path: string } }

export async function lensRead<T>(what: string, p: Record<string, string | number | undefined> = {}): Promise<T> {
  const q = new URLSearchParams({ what });
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== '') q.set(k, String(v));
  const r = await fetch(`/api/staff/lens?${q}`, { cache: 'no-store', credentials: 'same-origin' });
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? 'Could not load');
  return j;
}
export async function lensDo<T = { ok: boolean; until?: string }>(action: string, p: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch('/api/staff/lens', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...p }), credentials: 'same-origin' });
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? 'That did not work');
  return j;
}
export const DEVICE_WORDS = { phone: 'Phone', tablet: 'Tablet', desktop: 'Computer' } as const;
/** "Home (computer)" or the address when the page has no name. */
export const pageName = (r: { path: string; label?: string | null; device: LensPageRow['device'] }) => `${r.label && r.label !== r.path ? r.label : r.path} · ${DEVICE_WORDS[r.device]}`;
