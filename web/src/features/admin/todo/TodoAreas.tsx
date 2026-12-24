'use client';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { CarFilterBar, useCarFilter } from '@/features/car-picker/CarFilter';
import type { Area, When } from './area';

// Admin > To do in areas (REQ-817): a filter by urgency with counts, then one folding section per area. The most
// urgent area (and the one holding booking requests) starts open; the rest start closed with their counts on the heading. The lines themselves come from the
// server (Prompts), so every button keeps working as before.
export interface AreaSection { area: Area; label: string; counts: Record<When, number>; summary: string; open: boolean; lines: Array<{ key: string; when: When; cars: string[]; node: ReactNode }> }
const WHEN_LABEL: Array<['all' | When, string]> = [['all', 'All'], [1, 'Now'], [2, 'Today'], [3, 'When you can']];

export function TodoAreas({ sections: every }: { sections: AreaSection[] }) {
  // REQ-1356: with cars chosen, a line stays when one of its cars passes; the counts follow
  const refs = useMemo(() => every.flatMap((s) => s.lines.flatMap((l) => l.cars)), [every]);
  const { keeps } = useCarFilter(refs);
  const sections = useMemo(() => every.map((s, at) => {
    const before = every.slice(0, at).flatMap((x) => x.lines).reduce((n, l) => n + l.cars.length, 0);
    const lines = s.lines.filter((l, i) => {
      const from = s.lines.slice(0, i).reduce((n, x) => n + x.cars.length, before);
      return l.cars.length ? l.cars.some((_, c) => keeps(from + c)) : keeps(-1);
    });
    return lines.length === s.lines.length ? s : { ...s, lines, counts: { 1: 0, 2: 0, 3: 0, ...Object.fromEntries(([1, 2, 3] as const).map((w) => [w, lines.filter((l) => l.when === w).length])) } as Record<When, number> };
  }), [every, keeps]);
  const [when, setWhen] = useState<'all' | When>('all');
  const [open, setOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(sections.filter((s) => s.open).map((s) => [s.area, true])));
  const total = (w: 'all' | When) => sections.reduce((n, s) => n + (w === 'all' ? s.lines.length : s.counts[w]), 0);
  const shown = sections.map((s) => ({ ...s, lines: s.lines.filter((l) => when === 'all' || l.when === when) })).filter((s) => s.lines.length > 0);
  return (
    <div className="td-areas" data-testid="todo-areas">
      <CarFilterBar refs={refs} local />
      <div className="td-filter" role="group" aria-label="Show by urgency" data-testid="todo-filter">
        {WHEN_LABEL.map(([w, l]) => (
          <button key={String(w)} type="button" className="ui-chip" aria-pressed={when === w} disabled={w !== 'all' && total(w) === 0}
            onClick={() => setWhen(w)} data-testid={`todo-filter-${w}`}>{l} <span className="td-chip__n num">{total(w)}</span></button>))}
      </div>
      {shown.map((s) => (
        <details key={s.area} className="td-area" open={!!open[s.area] || when !== 'all' || undefined} data-testid={`todo-area-${s.area}`} data-area={s.area}
          onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (when === 'all' && o !== !!open[s.area]) setOpen((x) => ({ ...x, [s.area]: o })); }}>
          <summary className="td-area__head"><span className="td-area__label">{s.label}</span><span className={`td-area__count${s.counts[1] ? ' is-now' : ''}`}>{s.lines.length}</span>
            <span className="td-area__sub small muted">{s.summary}</span></summary>
          <ol className="gd-list">{s.lines.map((l) => <Fragment key={l.key}>{l.node}</Fragment>)}</ol>
        </details>))}
    </div>
  );
}
