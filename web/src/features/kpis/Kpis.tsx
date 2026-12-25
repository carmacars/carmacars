import { Card } from '@/features/admin/ui';
import { WeekGrid } from './WeekGrid';
import { kpiState, kpiTarget, kpiValue, type Kpi } from './model';

// Role KPIs (migration 1504): one table of a person's KPIs, by week (the scorecard) or for one week (Admin > Team > KPIs,
// the field portal). The targets are Program settings (kpi_*).
export function KpiWeeks({ weeks, title = 'KPIs' }: { weeks: Array<{ week_start: string; items: Kpi[] }>; title?: string }) {
  const first = weeks[0];
  if (!first || !first.items.length) return null;
  return (
    <Card title={title} testId="kpis">
      <WeekGrid label="KPIs by week" first="KPI" testId="kpi" weeks={weeks.map((w) => w.week_start)}
        rows={first.items.map((k) => ({ key: k.key, name: k.label, target: kpiTarget(k), cells: weeks.map((w) => { const x = w.items.find((y) => y.key === k.key);
          return { text: x ? kpiValue(x) : '', low: !!x && kpiState(x) === 'missed', title: x?.detail ?? undefined }; }) }))} />
      <p className="small muted">This week counts up to now. A rate with no cases yet is neither met nor missed. Hover a figure for its detail.</p>
    </Card>
  );
}
