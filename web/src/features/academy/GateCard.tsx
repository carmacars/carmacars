import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { Card } from '@/features/admin/ui';
import { gateWords, type GateState } from './gate';

// The academy gate of one staff member (0802), for Admin: held or open, the sections passed, (REQ-663: waivers are removed, so there is no Waive button). On the person's academy page and on the hiring card of a hire.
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
      {link && <p className="small"><Link prefetch={false} className="link" href={`/admin/academy/staff/${g.user_id}`}>Academy progress</Link></p>}
    </Card>
  );
}
