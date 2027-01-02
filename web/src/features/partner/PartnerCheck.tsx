import Link from '@/components/Link';
import { partnerSteps, type PartnerCheck as Check } from './supply';

// REQ-705: a partner car's request or offer shows Sales how to confirm the car is free, until the partner has a partner ID.
export function PartnerCheck({ check, partnerHref }: { check: Check; partnerHref?: string }) {
  const steps = partnerSteps(check);
  if (!check || steps.length === 0) return null;
  return (
    <section className="alert alert--info" data-testid="partner-check" aria-label={`Check with ${check.partner}`}>
      <h3 className="d5">Check with {check.partner} first</h3>
      <p className="small">{check.partner} has no partner ID with us yet, so we cannot see if this car is available.</p>
      <ol className="small">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
      {partnerHref && <p className="small"><Link prefetch={false} className="link" href={partnerHref}>Open {check.partner}</Link></p>}
    </section>
  );
}
