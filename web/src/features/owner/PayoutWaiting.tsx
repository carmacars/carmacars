import Link from '@/components/Link';
import { PAYOUT_WAITING } from '@/features/app-words/owner-money';
import type { PayoutStep } from './types';

// 6740 (REQ-1061): "Your payout goes out once you:" with each missing step as a link (home, Money > Statements, a statement).
export function PayoutWaiting({ steps }: { steps: PayoutStep[] }) {
  if (!steps.length) return null;
  return (
    <div className="alert alert--warn" role="status" data-testid="owner-payout-waiting">
      <span className="alert__title">{PAYOUT_WAITING.title}</span>
      <ul className="stack" style={{ margin: 0, paddingLeft: '1.2em' }}>
        {steps.map((s, i) => <li key={`${s.code}-${i}`}><Link prefetch={false} className="link" href={s.href}>{s.label}</Link></li>)}
      </ul>
    </div>
  );
}
