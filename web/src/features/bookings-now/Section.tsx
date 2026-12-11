import type { ReactNode } from 'react';
import { Card } from '@/features/admin/ui';

/** REQ-686: a card of its own, or (bare) a section inside the one Billing schedule card. */
export function Section({ bare, title, testId, aside, children }: { bare?: boolean; title: string; testId: string; aside?: ReactNode; children: ReactNode }) {
  if (!bare) return <Card title={title} testId={testId} aside={aside}>{children}</Card>;
  return (
    <section className="stack" data-testid={testId} aria-label={title}>
      <h3 className="d5" style={{ margin: 0 }}>{title} {aside ? <span className="muted small">{aside}</span> : null}</h3>
      {children}
    </section>
  );
}
