import { PLAN_COVERS } from './plan-covers';

/** REQ-1448: the link to what the Protection Plan covers, beside every place it is offered. */
export function PlanCovers() {
  return <a className="link" href={PLAN_COVERS.path} target="_blank" rel="noopener" data-testid="plan-covers-link">{PLAN_COVERS.link}<span className="vh"> (opens in a new tab)</span></a>;
}
