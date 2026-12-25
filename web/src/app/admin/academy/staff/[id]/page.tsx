import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { adminRead } from '@/server/admin/api';
import { Card, PageHead, Table } from '@/features/admin/ui';
import '@/features/academy/academy.css';
import { Act } from '@/features/admin/Act';
import { pct, sectionLine, type DetailPath, type PathRow } from '@/features/academy/model';
import { AcademyGateCard } from '@/features/academy/GateCard';
import type { GateState } from '@/features/academy/gate';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Academy progress', path: '/admin/academy', noindex: true, description: 'One staff member\'s training progress.' });

// One staff member's progress (Release 21b, item 9): each path's sections, scores and attempts; open a section early.
// 1154: attempts answered too fast are counted, and an Admin resets chosen sections.
// r50 hotfix 2 (5261, REQ-155): one line a section ("lessons x of y, z skipped" and the quiz); a tap shows each wrong
// question with the answer given and the right one, per try.
export default async function AcademyPerson({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { user } = await requireAdmin(`/admin/academy/staff/${id}`);
  const p = await adminRead<{ user: { id: string; name: string; email: string } | null; paths: PathRow[]; attempts: Array<{ section: string; score_bps: number; passed: boolean; at: string }> }>(user.id, 'academy_progress', { user_id: id });
  if (!p.user) notFound();
  const here = `/admin/academy/staff/${id}`;
  // 0802: held or open, and the waiver
  const gate = await adminRead<GateState>(user.id, 'academy_gate_state', { user_id: id }).catch(() => null);
  // R51 (5199, REQ-130): attempts voided or flagged for AI, automation or cheating signals, with what the quiz page saw
  const detail = await adminRead<{ paths: DetailPath[] }>(user.id, 'academy_detail', { user_id: id }).catch(() => ({ paths: [] as DetailPath[] }));
  const byId = new Map(detail.paths.flatMap((x) => x.sections).map((x) => [x.id, x]));
  const when = (iso: string) => new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const voided = await adminRead<Array<{ id: string; section: string; at: string; voided: boolean; words: string; seconds: number | null }>>(user.id, 'academy_voided', { user_id: id }).catch(() => []);
  return (
    <>
      <PageHead record title={p.user.name} kicker="Academy" purpose={p.user.email}><Link prefetch={false} className="btn btn--sm btn--quiet" href="/admin/academy">All staff</Link></PageHead>
      {gate && gate.sections > 0 && <AcademyGateCard g={gate} refresh={[here]} />}
      {!p.paths.length && <p className="muted">No path: give this person a staff function in Settings &gt; Staff.</p>}
      {/* order: the learning paths in course order */ p.paths.map((path) => (
        <Card key={path.code} title={`${path.title}${path.passed ? ' (passed)' : ''}`}>
          {/* 1154: the chosen sections start over for this person (passes, lessons watched, reading clock); the attempts stay on record; logged */}
          <div><Act action="academy_reset" payload={{ user_id: id }} label="Reset sections" title={`Reset sections for ${p.user!.name}`} submitLabel="Reset" refresh={[here]} done="Reset."
            fields={path.sections.map((r) => ({ name: `s_${r.id}`, label: `${r.title}${r.passed ? ' (passed)' : ''}`, type: 'bool' as const, value: false }))} testId={`reset-${path.code}`} /></div>
          <ul className="ac-sections" data-testid={`ap-${path.code}`}>{/* order: the lessons in course order */ path.sections.map((r) => {
            const x = byId.get(r.id);
            const line = x ? sectionLine(x) : `lessons ${r.viewed} of ${r.lessons} · ${r.passed ? `passed, best ${pct(r.best_bps)}` : 'no quiz yet'}`;
            const state = r.passed ? null : !r.open ? 'Closed' : r.unlocked_early ? 'Opened early' : null;
            return (
              <li key={r.id} data-testid={`ap-row-${r.slug}`}>
                <details>
                  <summary><b>{r.title}</b>{state ? <span className="small muted"> · {state}</span> : null}<br /><span className="small" data-testid={`ap-line-${r.slug}`}>{line}</span></summary>
                  <div className="stack-s small ac-tries">
                    {!x?.attempts.length && <p className="muted">No quiz yet.</p>}
                    {newestFirst(x?.attempts ?? [], 'at').map((a) => (
                      <div key={a.at} data-testid={`ap-try-${r.slug}`}>
                        <p><b>{when(a.at)}</b>: {a.voided ? 'voided' : `${a.correct} of ${a.total} (${pct(a.score_bps)}), ${a.passed ? 'passed' : 'not passed'}`}</p>
                        {a.wrong.length > 0 && <ol className="ac-wrong">{a.wrong.map((w) => (
                          <li key={w.q}>{w.prompt}<br /><span className="is-wrong">Gave: {w.given ?? 'no answer'}</span><br /><span className="is-right">Right: {w.right}</span></li>))}</ol>}
                      </div>))}
                    {!!r.flagged && <p className="muted">{r.flagged} {r.flagged === 1 ? 'try was' : 'tries were'} answered too fast.</p>}
                  </div>
                </details>
                {/* a closed section opens early in one tap, without opening the details */}
                {!r.open && !r.passed && <div className="ac-open-early"><Act action="academy_unlock" payload={{ user_id: id, section: r.id }} label="Open early" testId={`unlock-${r.slug}`} refresh={[here]}
                  fields={[{ name: 'reason', label: 'Reason', required: true, placeholder: 'For example: experienced in this work' }]} done="Opened." /></div>}
              </li>); })}</ul>
        </Card>
      ))}
      {voided.length > 0 && <Card title="Voided or flagged attempts" testId="ap-voided" tone="warn">
        <Table list="academy-voided" rows={voided as unknown as Array<Record<string, unknown>>} testId="ap-voided-list" cols={[{ key: 'section', label: 'Section' },
          { key: 'voided', label: 'Result', render: (r) => (r.voided ? 'Voided' : 'Flagged (graded)') }, { key: 'words', label: 'What the quiz page saw' },
          { key: 'at', label: 'When', render: (r) => new Date(String(r.at)).toLocaleString('en-CA', { timeZone: 'America/Toronto' }) }]} />
        <p className="small muted">A web page cannot stop an AI agent that controls the browser; these signals make it detectable. Talk to the person before you reset a section.</p>
      </Card>}
    </>
  );
}
