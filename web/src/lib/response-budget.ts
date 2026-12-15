// REQ-318: the response budget (docs/perf/response-budget.json) measured on the live site every night (audits.yml, job
// budget; web/tests/lint/response-budget.mjs). Pure, unit tested in response-budget.test.ts.
export interface BudgetPage { path: string; portal: string; ttfb_ms: number; fcp_ms: number }

/** The 75th percentile of the times (nearest rank). */
export function p75(ms: readonly number[]): number {
  const s = [...ms].sort((a, b) => a - b);
  return s.length ? s[Math.ceil(s.length * 0.75) - 1]! : 0;
}

/** The pages whose measured first byte p75 is over their budget, with both numbers. A page not measured is not judged. */
export function overBudget(pages: readonly BudgetPage[], measured: Record<string, readonly number[]>): Array<{ path: string; p75: number; budget: number }> {
  return pages.filter((p) => measured[p.path]?.length).map((p) => ({ path: p.path, p75: p75(measured[p.path]!), budget: p.ttfb_ms }))
    .filter((r) => r.p75 > r.budget);
}
