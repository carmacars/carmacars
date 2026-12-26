import { PLAN_TERMS } from './plan-terms';

/** REQ-1448: who provides the Protection Plan and the link to its terms, beside every place it is offered. */
export function PlanTerms() {
  return <>{PLAN_TERMS.by} <a className="link" href={PLAN_TERMS.url} target="_blank" rel="noopener" data-testid="plan-terms-link">{PLAN_TERMS.link}<span className="vh"> (opens in a new tab)</span></a></>;
}
