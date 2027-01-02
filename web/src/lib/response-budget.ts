// REQ-318: the response budget (docs/perf/response-budget.json) measured every night (audits.yml; web/tests/lint/response-budget.mjs):
// the public pages on the live site, the portal pages on the local stack as a phone. Pure, unit tested in response-budget.test.ts.
export interface BudgetPage { path: string; portal: string; ttfb_ms: number; fcp_ms: number }

/** The 75th percentile of the times (nearest rank). */
export function p75(ms: readonly number[]): number {
  const s = [...ms].sort((a, b) => a - b);
  return s.length ? s[Math.ceil(s.length * 0.75) - 1]! : 0;
}

/** The pages whose measured p75 (first byte, or first paint with 'fcp_ms') is over their budget, with both numbers. A page not measured is not judged. */
export function overBudget(pages: readonly BudgetPage[], measured: Record<string, readonly number[]>, of: 'ttfb_ms' | 'fcp_ms' = 'ttfb_ms'): Array<{ path: string; what: string; p75: number; budget: number }> {
  return pages.filter((p) => measured[p.path]?.length).map((p) => ({ path: p.path, what: of === 'ttfb_ms' ? 'first byte' : 'first paint', p75: p75(measured[p.path]!), budget: p[of] }))
    .filter((r) => r.p75 > r.budget);
}
