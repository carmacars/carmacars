import type { ReactNode } from 'react';
import { d } from '@/features/admin/ui';

/** Measures by week, one owner for the KPIs and the scorecard: a table with the weeks across, and on a phone one week at a time, the
 *  newest open (seven columns needed a sideways swipe and the figures were off the screen). */
export interface WeekRow { key: string; name: string; target?: string; cells: Array<{ text: ReactNode; low?: boolean; title?: string }>; total?: boolean }
export function WeekGrid({ label, first, weeks, rows, testId }: { label: string; first: string; weeks: string[]; rows: WeekRow[]; testId?: string }) {
  const cls = (low?: boolean) => `num adm-score${low ? ' adm-score--low' : ''}`;
  return (
    <>
      <div className="adm-scroll wkg-wide" tabIndex={0} role="region" aria-label={label}>
        <table className="adm-table adm-table--dense">
          <thead><tr><th scope="col">{first}</th><th scope="col" className="wrap">Target</th>{/* order: weeks across, a chart */ weeks.map((w) => <th key={w} scope="col" className="num">Week of {d(w)}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}><th scope="row" className="wrap">{r.name}</th><td className="wrap">{r.target}</td>
              {r.cells.map((c, i) => <td key={weeks[i]} className={cls(c.low)} title={c.title} data-testid={testId ? `${testId}-${r.key}-${weeks[i]}` : undefined}>{r.total ? <b>{c.text}</b> : c.text}</td>)}</tr>))}</tbody>
        </table>
      </div>
      <div className="wkg-phone">{/* order: the newest week first */ [...weeks.keys()].sort((a, b) => weeks[b]!.localeCompare(weeks[a]!)).map((i, n) => (
        <details key={weeks[i]} open={n === 0}>
          <summary>Week of {d(weeks[i]!)}</summary>
          <dl>{rows.map((r) => <div key={r.key}><dt>{r.name}{r.target && <small>{r.target}</small>}</dt><dd className={cls(r.cells[i]!.low)}>{r.total ? <b>{r.cells[i]!.text}</b> : r.cells[i]!.text}</dd></div>)}</dl>
        </details>))}</div>
    </>
  );
}
