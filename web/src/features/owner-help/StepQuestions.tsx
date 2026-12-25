import Link from '@/components/Link';
import { forStep } from './help';

// REQ-1374: what owners ask at this step, each answer one tap away, then Messages, which answers by itself or brings a person.
export function StepQuestions({ step }: { step: string }) {
  const list = forStep(step);
  return (
    <details className="os-script" data-testid="os-questions" data-guide="os-questions">
      <summary className="small">Questions about this step</summary>
      {list.map((x) => <p className="small" key={x.key}><b>{x.q}</b><br />{x.a}</p>)}
      <p className="small"><Link prefetch={false} className="link" href="/owner/messages">Ask us something else</Link></p>
    </details>
  );
}
