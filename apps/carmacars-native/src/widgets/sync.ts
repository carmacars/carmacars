import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useApp } from '@/app-state';
import type { GlanceView, GlanceWork } from '@/shared';
import Glance from './glance';
import { glanceProps } from './props';
import Trip, { type TripProps } from './trip';
import Work, { type WorkProps } from './work';

// REQ-1123: keeps the home and lock screen widget and the trip's Live Activity up to date. The app reads the server's
// glance (web server/mobile/glance.ts) when it opens, comes back to the front, or the account changes, and hands the first
// card to the widget. A trip due within a day gets its Live Activity; once it has no trip due, the activity ends. Signed out,
// the widget says so and no activity stays. An Admin's preview of another account never reaches the widget.
const MIN_GAP_MS = 60_000;

type Live = { getId(): string; update(p: TripProps): Promise<void>; end(policy?: 'default' | 'immediate'): Promise<void> };
type Factory = { start(p: TripProps, url?: string): Live; getInstances(): Live[] };

/** What the Live Activity should show for a glance (null: no activity). Pure, for the tests. */
export function tripProps(v: GlanceView | null): TripProps | null {
  const t = v?.trip;
  if (!t) return null;
  return { car: t.car, label: t.label, until: t.until, number: t.number, pickup: /^pickup/i.test(t.label) };
}

/** REQ-1191: what the work Live Activity shows for a glance (null: none). An empty `until` means no clock. Pure, for the tests. */
export function workProps(v: GlanceView | null): WorkProps | null {
  const w: GlanceWork | null | undefined = v?.work;
  return w ? { kind: w.kind, title: w.title, detail: w.detail, until: w.until ?? '', path: w.path } : null;
}

type LiveW = { getId(): string; update(p: WorkProps): Promise<void>; end(policy?: 'default' | 'immediate'): Promise<void> };
type FactoryW = { start(p: WorkProps, url?: string): LiveW; getInstances(): LiveW[] };
async function showWork(p: WorkProps | null) {
  const f = Work as unknown as FactoryW | null;
  if (!f) return;
  try {
    const all = f.getInstances();
    if (!p) { await Promise.all(all.map((a) => a.end('immediate').catch(() => undefined))); return; }
    const [first, ...rest] = all;
    await Promise.all(rest.map((a) => a.end('immediate').catch(() => undefined)));
    if (first) await first.update(p); else f.start(p, `carmacars://${p.path.replace(/^\//, '')}`);
  } catch { /* Live Activities turned off in Settings, or an iPhone without them */ }
}

async function showTrip(p: TripProps | null, url: string | null) {
  const f = Trip as unknown as Factory | null;
  if (!f) return;
  try {
    const all = f.getInstances();
    if (!p) { await Promise.all(all.map((a) => a.end('immediate').catch(() => undefined))); return; }
    const [first, ...rest] = all;
    await Promise.all(rest.map((a) => a.end('immediate').catch(() => undefined)));
    if (first) await first.update(p); else f.start(p, url ?? undefined);
  } catch { /* Live Activities turned off in Settings, or an iPhone without them */ }
}

export function useWidgetSync() {
  const { api, ready, me, preview } = useApp();
  const last = useRef(0);
  const who = me?.user.id ?? null;
  useEffect(() => {
    if (!ready || preview) return;
    let gone = false;
    const run = async (force: boolean) => {
      if (!force && Date.now() - last.current < MIN_GAP_MS) return;
      last.current = Date.now();
      if (!who) { Glance.updateSnapshot(glanceProps(null, true)); await showTrip(null, null); await showWork(null); return; }
      const r = await api.call('glance').catch(() => null);
      if (gone || !r || !r.ok) return;
      const v = r.data as GlanceView;
      Glance.updateSnapshot(glanceProps(v.cards[0] ?? null, false));
      await showTrip(tripProps(v), v.trip ? `carmacars://${v.trip.path.replace(/^\//, '')}` : null);
      await showWork(workProps(v));
    };
    void run(true);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void run(false); });
    return () => { gone = true; sub.remove(); };
  }, [api, ready, who, preview]);
}
