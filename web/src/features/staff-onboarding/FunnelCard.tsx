import Link from '@/components/Link';
import { Card, Kv } from '@/features/admin/ui';
import { Act } from '@/features/admin/Act';

// r48 FE (3191): the top of Admin > Hiring > Pipeline: the WhatsApp links that are missing (nobody can join a group
// without them), the Sales staff by academy progress, and the one-time re-send of the Sales referrals and interview links.
export interface Funnel {
  sales_academy: { people: number; not_started: number; in_progress: number; done: number; stalled_2_days: number };
  whatsapp_links_missing: string[];
  resends: { waiting: number; sent: number; reopened: number; skipped: number };
  /** 5500 (REQ-672): the last 30 days, step by step */
  steps?: { days: number; applied: number; ai_sent: number; ai_started: number; ai_finished: number; ai_scored: number; ai_passed: number; hired: number;
    referred: number; declined: number; stuck: number; reinvite: number };
}
const STEP_WORDS: Array<[keyof NonNullable<Funnel['steps']>, string]> = [['applied', 'Applied'], ['ai_sent', 'AI interview sent'], ['ai_started', 'Started'],
  ['ai_finished', 'Finished'], ['ai_scored', 'Scored'], ['ai_passed', 'Passed'], ['hired', 'Hired']];
const LINK_NAME: Record<string, string> = { whatsapp_team_group_url: 'Team group', whatsapp_sales_group_url: 'Sales group' };

export function FunnelCard({ f }: { f: Funnel | null }) {
  if (!f) return null;
  const a = f.sales_academy;
  return (
    <>
      {f.whatsapp_links_missing.length > 0 && <p className="alert alert--error" role="alert" data-testid="whatsapp-links-missing"><span>
        No WhatsApp link set for the {f.whatsapp_links_missing.map((k) => LINK_NAME[k] ?? k).join(' and the ')}: new staff see no link and cannot join. In WhatsApp: the group &gt; Invite via link &gt; Reset link (keep Add other members for admins only and Approve new participants on), then paste it in{' '}
        <Link prefetch={false} className="link" href="/admin/settings/program">Settings &gt; Program</Link>.</span></p>}
      {f.steps && <Card title={`Hiring funnel, last ${f.steps.days} days`} testId="hiring-steps">
        <div data-testid="hiring-steps-list"><Kv rows={STEP_WORDS.map(([k, w]) => [w, String(f.steps![k])])} /></div>
        <p className="small">Also: {f.steps.referred} referred to another role, {f.steps.declined} declined.</p>
        {f.steps.stuck > 0 && <p className="alert alert--warn" role="status" data-testid="hiring-stuck"><span>{f.steps.stuck} finished AI interview{f.steps.stuck === 1 ? ' is' : 's are'} not scored after 2 hours. Each has a To do; scoring keeps trying.</span></p>}
        {f.steps.reinvite > 0 && <div className="stack" data-testid="hiring-reinvite">
          <p className="small">{f.steps.reinvite} applicant{f.steps.reinvite === 1 ? '' : 's'} passed the screening but were sent to Sales by the old rule that referred everyone.</p>
          <Act action="hiring_reinvite_referred" payload={{}} label={`Send ${f.steps.reinvite} a fresh AI interview`} variant="primary" testId="hiring-reinvite-send"
            refresh={['/admin/hiring?tab=stages']} done="Sent: each has a fresh AI interview link by email."
            confirm={`Email ${f.steps.reinvite} applicant${f.steps.reinvite === 1 ? '' : 's'} a fresh AI interview link? This cannot be unsent.`} /></div>}
      </Card>}
      <Card title="Sales funnel">
        <p className="small" data-testid="sales-academy-counts">Sales staff in the academy: {a.people} in all, {a.not_started} not started, {a.in_progress} in progress, {a.done} done{a.stalled_2_days ? `; ${a.stalled_2_days} with no progress for 2 days or more (nudged on day 1, 2 and 4)` : ''}.</p>
        {(f.resends.waiting + f.resends.sent + f.resends.reopened + f.resends.skipped) > 0 && <p className="small" data-testid="hiring-resends">Re-send of the Sales referrals and interview links: {f.resends.sent} sent, {f.resends.waiting} waiting (a few every 15 minutes), {f.resends.skipped} skipped (already applied or finished){f.resends.reopened ? `, ${f.resends.reopened} Sales applicants decided again on the corrected bar` : ''}.</p>}
      </Card>
    </>
  );
}
