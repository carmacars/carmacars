import './request-notice.css';
import { REQUEST_POINTS, REQUEST_TITLE } from './request-copy';

/** REQ-NOTBOOKING: one callout for every place a renter requests a car. It lists the three points. */
export function RequestNotice({ testId = 'request-notice' }: { testId?: string }) {
  return (
    <div className="rqn" role="note" data-testid={testId}>
      <p className="rqn__title">{REQUEST_TITLE}</p>
      <ul className="rqn__list">{REQUEST_POINTS.map((t) => <li key={t}>{t}</li>)}</ul>
    </div>
  );
}
