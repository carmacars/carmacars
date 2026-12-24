import { Act } from '@/features/admin/Act';
import { $, Card } from '@/features/admin/ui';

// REQ-1040, REQ-1219: the dispute-or-pay steps of one toll, parking or traffic ticket, with every direct link and the button for the step
// that is next. One component for the Admin and the Staff (Finance) notice pages; the database says what is allowed (app.ticket_flow).
export interface TicketFlow {
  stage: string | null; next_step: string; can_file: boolean; can_decide: boolean; can_pay: boolean; can_charge: boolean; deposit_left_cents: number | null; reference: string | null; grounds?: string | null;
  steps: Array<{ n: number; label: string; state: 'done' | 'current' | 'waiting' | 'todo' | 'skipped' }>;
  links: Array<{ key: string; label: string; url: string; external: boolean; step: number }>;
}
const MARK: Record<string, string> = { done: 'Done', current: 'Now', waiting: 'Waiting', todo: 'To do', skipped: 'Not needed' };

export function TicketSteps({ id, flow, refresh }: { id: string; flow: TicketFlow | null | undefined; refresh: string[] }) {
  if (!flow) return null;
  const P = { id };
  return (
    <Card title="Dispute or pay, then charge" testId="ticket-steps" tone={flow.stage === 'to_file' ? 'next' : undefined}>
      <p data-testid="ticket-next"><b>Next:</b> {flow.next_step}</p>
      {flow.grounds && <p className="small" data-testid="ticket-grounds">Grounds to dispute: {flow.grounds}</p>}
      <ol className="adm-list">{flow.steps.map((s) => <li key={s.n} data-testid={`ticket-step-${s.n}`}><span><b>{s.n}. {s.label}</b></span> <span className="muted small">{MARK[s.state] ?? s.state}</span></li>)}</ol>
      <ul className="adm-list" data-testid="ticket-links">{flow.links.map((l) => (
        <li key={l.key}>{l.external ? <a className="link" href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a> : <a className="link" href={l.url}>{l.label}</a>} <span className="muted small">step {l.step}</span></li>))}</ul>
      {flow.deposit_left_cents != null && <p className="small muted">Deposit still held: {$(flow.deposit_left_cents)}. A charge uses it first.</p>}
      {flow.reference && <p className="small muted">Dispute reference: {flow.reference}</p>}
      <div className="adm-actions">
        {flow.can_file && <Act action="toll_dispute" payload={P} label={flow.stage === 'filed' ? 'Update the dispute' : flow.stage === 'not_disputed' ? 'I disputed it anyway' : 'I filed the dispute'} variant="primary" testId="ticket-file"
          fields={[{ name: 'reason', label: 'Grounds given to the issuer', required: true }, { name: 'reference', label: 'Issuer reference (the number it gave)' }]} refresh={refresh} />}
        {flow.can_decide && <>
          <Act action="toll_dispute" payload={{ id, stage: 'won' }} label="Dispute won" testId="ticket-won" fields={[{ name: 'note', label: 'What the issuer decided', required: true }]} refresh={refresh} />
          <Act action="toll_dispute" payload={{ id, stage: 'lost' }} label="Dispute lost" variant="danger" testId="ticket-lost" fields={[{ name: 'note', label: 'What the issuer decided', required: true }]}
            confirm="The notice is kept. An Admin To do opens to pay it, and the renter is then charged from the deposit first." refresh={refresh} />
        </>}
      </div>
    </Card>
  );
}
