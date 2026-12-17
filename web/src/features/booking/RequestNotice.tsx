import './request-notice.css';
import { REQUEST_ONE_LINE, REQUEST_POINTS, REQUEST_TITLE } from './request-copy';

/** REQ-NOTBOOKING: one callout for every place a renter requests a car. `full` lists the three points; `line` is one sentence. */
export function RequestNotice({ variant = 'full', testId = 'request-notice' }: { variant?: 'full' | 'line'; testId?: string }) {
  if (variant === 'line') return <p className="rqn rqn--line" data-testid={testId}><b>Estimate, not final.</b> {REQUEST_ONE_LINE}</p>;
  return (
    <div className="rqn" role="note" data-testid={testId}>
      <p className="rqn__title">{REQUEST_TITLE}</p>
      <ul className="rqn__list">{REQUEST_POINTS.map((t) => <li key={t}>{t}</li>)}</ul>
    </div>
  );
}
