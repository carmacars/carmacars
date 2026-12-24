import type { ReactNode } from 'react';
import Link from '@/components/Link';
import type { NextStep } from './next-step';

// The booking's next step (next-step.ts), under the status at the top of the Admin and staff booking pages: one
// sentence, who does it, and at most one button.
export function NextStepPanel({ s }: { s: NextStep }) {
  return (
    <section className="adm-next" aria-labelledby="next-step-h" data-testid="next-step" data-step={s.step}>
      <div className="adm-next__text">
        <h2 className="adm-next__h" id="next-step-h">Next step</h2>
        <p className="adm-next__say" data-testid="next-step-text">{s.text}</p>
        <p className="small muted" data-testid="next-step-who">Who: {s.who}</p>
        {/* Release 24b: the handover essentials, a hard priority: the car is not released without them */}
        {s.essentials && <ul className="adm-next__list small" aria-label="Before the car goes out" data-testid="next-step-essentials">
          {s.essentials.map((e) => <li key={e.key} data-testid={`essential-${e.key}`} data-done={e.done ? 'yes' : 'no'}>{e.done ? 'Done: ' : 'Needed: '}{e.label}</li>)}
        </ul>}
      </div>
      {s.action && <Link prefetch={false} className="btn btn--primary btn--sm" href={s.action.href} data-testid={s.action.testId}>{s.action.label}</Link>}
    </section>
  );
}

// The other actions of the booking in one menu (details and summary: opens with Enter or Space, every action inside is
// a normal button or link). Nothing shows when no action applies.
/** `label` and `testId` name a second menu on a page (a card's own More); `start` opens it to the right of its button (in a card). */
export function MoreActions({ children, label = 'More actions', testId = 'more-actions', start = false }: { children: ReactNode; label?: string; testId?: string; start?: boolean }) {
  const items = (Array.isArray(children) ? children : [children]).flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== '');
  if (!items.length) return null;
  return (
    <details className={`adm-more${start ? ' adm-more--start' : ''}`} data-testid={testId}>
      <summary className="btn btn--ghost btn--sm" data-testid={`${testId}-open`}>{label}</summary>
      <div className="adm-more__menu" role="group" aria-label={label}>{children}</div>
    </details>
  );
}
