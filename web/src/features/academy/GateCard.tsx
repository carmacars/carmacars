import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { Card } from '@/features/admin/ui';
import { gateWords, type GateState } from './gate';

// The academy gate of one staff member (0802), for Admin: held or open, the sections passed, and Waive (with a reason) or
// Take the waiver back. On the person's academy page and on the hiring card of a hire.
export function AcademyGateCard({ g, refresh, link = false }: { g: GateState; refresh: string[]; link?: boolean }) {
  return (
    <Card title="Academy gate" testId="academy-gate-card">
      <p className="small" data-testid="academy-gate-state">{gateWords(g)}</p>
      {(g.required?.length ?? 0) > 0 && <div className="stack" data-testid="academy-required-admin">
        <p className="small"><b>Required before they continue (stuck on a page):</b></p>
        <ul className="small">{g.required!.map((r) => <li key={r.id}>{r.title} <span className="muted">for {r.area}</span>{' '}
          <Act action="academy_assignment_clear" payload={{ id: r.id }} label="Clear" title={`Clear "${r.title}"`} submitLabel="Clear" testId={`academy-required-clear-${r.id}`} refresh={refresh}
            done="Cleared: that part of the portal opens again." fields={[{ name: 'reason', label: 'Reason (kept in the audit log)', required: true, placeholder: 'For example: shown in person how this page works' }]} /></li>)}</ul>
      </div>}
      {(g.practice?.runs.length ?? 0) > 0 && <div className="stack" data-testid="academy-practice-admin">
        <p className="small"><b>Practice runs{g.practice!.exempt ? ' (not required: passed before practice existed)' : ''}:</b></p>
        <ul className="small">{g.practice!.runs.map((r) => <li key={r.code}>{r.title}: {r.done ? `done${r.times && r.times > 1 ? ` ${r.times} times` : ''}, ${r.mistakes === 0 ? 'no mistakes' : `${r.mistakes} mistake${r.mistakes === 1 ? '' : 's'}`} last time, ${r.mode === 'own' ? 'on their own' : 'with each step shown'}` : r.required ? 'to do (required)' : 'not done'}</li>)}</ul>
      </div>}
      {link && <p className="small"><Link prefetch={false} className="link" href={`/admin/academy/staff/${g.user_id}`}>Academy progress</Link></p>}
      {!g.waiver && !g.done && <p className="small pa-prompt__error" data-testid="academy-waive-warning"><b>Do not use this unless you must.</b> Waivers are overused. Everyone finishes the first 6 sections ({g.passed} passed so far); a waiver is refused before that and waives only the rest.</p>}
      {g.waiver
        ? <Act action="academy_waive" payload={{ user_id: g.user_id, on: false }} label="Take the waiver back" testId="academy-unwaive" refresh={refresh} done="The gate holds them again until they pass." confirm="Hold them again until they pass the academy?" />
        : !g.done && <Act action="academy_waive" payload={{ user_id: g.user_id, on: true }} label="Waive the academy" testId="academy-waive" refresh={refresh} done="Waived: their portal is open."
            fields={[{ name: 'reason', label: 'Reason (kept in the audit log)', required: true, placeholder: 'For example: years of the same work elsewhere' }]} />}
    </Card>
  );
}
