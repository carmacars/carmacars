import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import '@/features/academy/academy.css';
import './practice.css';
import { PageHead } from '@/features/admin/ui';
import { academyPractice } from '@/server/academy';
import { Practice } from './Practice';
import { practiceWords, type PracticeState } from './model';
import { runByCode } from './runs';

// REQ-786: the practice runs on the academy home (learn by doing, from the first day) and the page of one run.
export function PracticeList({ p, base }: { p: PracticeState | undefined; base: string }) {
  if (!p?.runs.length) return null;
  const mine = p.runs.filter((r) => r.required || !p.all);
  const total = p.exempt || p.all ? 0 : mine.filter((r) => r.required).length;
  const done = mine.filter((r) => r.required && r.done).length;
  // REQ-794: grouped as the job goes (the screens of the role first, then bookings with both sides, then after the trip)
  const groups: Array<[string, PracticeState['runs']]> = [];
  for (const r of p.runs) {
    const g = runByCode(r.code)?.group ?? 'Your screens';
    const at = groups.find(([x]) => x === g);
    if (at) at[1].push(r); else groups.push([g, [r]]);
  }
  return (
    <section className="pt-card stack" aria-labelledby="pr-list" data-testid="academy-practice">
      <h2 className="d4" id="pr-list">Practice: learn by doing</h2>
      <p className="small">Do the real jobs of your role on a copy of the real screens, with a sample customer and car. Many runs switch between the renter&apos;s phone and your portal, so you see both sides; codes and messages pop up on the sample phone. Nothing is saved or sent. Try them before the lessons, between them or after: whatever way you learn best.{total ? ` ${practiceWords(done, total, p.left > 0)}` : ''}</p>
      {groups.map(([g, rows]) => (
        <div key={g} className="stack">
          <h3 className="pr-group">{g}</h3>
          <ul className="pr-runs">
            {rows.map((r) => (
              <li key={r.code} data-testid={`practice-run-${r.code}`}>
                <span><Link prefetch={false} className="link" href={`${base}/practice/${r.code}`}>{r.title}</Link>
                  {r.required && <span className="ac-badge ac-badge--core">Required</span>}
                  {r.done && <span className="small muted"> · {r.mistakes === 0 ? 'no mistakes' : `${r.mistakes} mistake${r.mistakes === 1 ? '' : 's'}`}{r.mode === 'own' ? ', on your own' : ''}</span>}</span>
                <span className={`ac-badge${r.done ? ' ac-badge--ok' : ''}`}>{r.done ? 'Done' : 'To do'}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

export async function PracticePage({ userId, base, code }: { userId: string; base: string; code: string }) {
  const run = /^[a-z_]{2,20}$/.test(code) ? runByCode(code) : undefined;
  if (!run) notFound();
  const p = await academyPractice(userId);
  const row = p.runs.find((r) => r.code === code);
  if (!row) {
    return (<><PageHead title="Not one of your runs" kicker="Academy · Practice" /><p className="alert alert--warn" role="status"><span>This practice run is for another role.</span></p><p><Link prefetch={false} className="link" href={base}>Back to the academy</Link></p></>);
  }
  return (
    <>
      <PageHead title={run.title} kicker={`Academy · Practice · ${run.role}`} purpose="Practice on a copy of the real screen. Nothing is saved or sent."><Link prefetch={false} className="btn btn--quiet btn--sm" href={base}>Academy</Link></PageHead>
      <Practice run={run} base={base} done={row.done} />
    </>
  );
}
