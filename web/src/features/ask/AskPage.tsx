import './ask.css';
import Link from '@/components/Link';
import { door } from '@/server/door';
import { AskCard } from './AskCard';
import { askOutcome, type Ask } from './model';

// The page an alert about a question opens (REQ-1560), for Admins, office staff and field staff; the same page inside the phone
// app. Without ?q= (or once that one is settled): the next open question, else that nothing waits.
export async function AskPage({ userId, aal, q, base, path }: { userId: string; aal?: 'aal1' | 'aal2' | null; q?: string; base: '/admin' | '/staff'; path: string }) {
  const list = await door<Ask[]>(userId, 'ops_read', 'ask_list', {}, aal);
  const open = list.filter((x) => x.status === 'open');
  const it = open.find((x) => x.id === q);
  const next = open.find((x) => !x.off_until);
  if (it) return <AskCard q={it} base={base} refresh={[path]} />;
  return (
    <div className="ask" data-testid="ask-none">
      <h1 className="ask__title">{q ? 'This one is settled' : 'No agent needs you now'}</h1>
      {q && <p>{askOutcome(list, q, 0)}</p>}
      <p className="ask__links">{next ? <Link prefetch={false} className="btn btn--primary btn--sm" href={`${path}?q=${next.id}`}>Open the next question</Link> : <Link prefetch={false} className="btn btn--ghost btn--sm" href={path === '/staff/field/ask' ? '/staff/field' : base}>Back to the start</Link>}</p>
    </div>
  );
}
