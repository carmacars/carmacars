import type { ReactNode } from 'react';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Act } from '@/features/admin/Act';
import { DECISION_WORDS, emailLine, type DecisionRow } from '@/features/careers/admin/DecisionEmails';
import { Badge, Card, Kv, PageHead, Table, Tabs, d, t } from '@/features/admin/ui';
import { Rubric, type OwnerCheck } from '@/features/careers/admin/Rubric';
import { Hire } from '@/features/careers/admin/Hire';
import type { HireStatus } from '@/features/careers/hire';
import { AcademyGateCard } from '@/features/academy/GateCard';
import type { GateState } from '@/features/academy/gate';
import { AiInterview, type AiInterviewData } from '@/features/careers/admin/AiInterview';
import { RECOMMENDATION_WORDS } from '@/features/careers/ai-interview';
import { fmtSlot, MANILA, SOURCE_WORDS, STATUS_WORDS, type Criterion } from '@/features/careers/model';
import { ContactButtons } from '@/features/phone/QuoButtons';
import { door } from '@/server/door';
import type { ApprovalRow } from '@/features/staff-onboarding/model';
import { stop } from '@/lib/clock';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Candidate', path: '/admin/hiring', noindex: true, description: 'One application: the answers and the score, the call, the rubric beside the call guide, and the decision.' });
type R = Record<string, unknown>;
interface Detail {
  /** 5135: the salesperson whose invite link the candidate applied from */ recruited_by?: string | null;
  application: { id: string; role: string; role_slug: string; status: string; full_name: string; email: string | null; phone: string | null; profile_name: string | null; source: string;
    utm: Record<string, string>; score: number | null; score_points: number | null; score_max: number | null; pass_mark: number; knockouts: string[]; ko_reasons: string[]; created_at: string;
    slot_starts_at: string | null; mode: string | null; meet_url: string | null; booking_url: string; final_score: number | null; interview_score: number | null; rank: number | null;
    referred_role: string | null; referred_from: string | null; referral_application: string | null; note: string | null; hired_user_id: string | null; purged: boolean;
    location?: string | null; location_area?: string | null; location_mismatch?: boolean; move_remote?: boolean; phone_country?: string | null; ip_country?: string | null };
  role: { slug: string; title: string; short_title: string; staff_kind: string; va_function: string | null; remote: boolean; test_task: string | null;
    call_guide: { steps?: Array<[string, string]>; questions?: Array<[string, string]> } };
  breakdown: Array<{ key: string; label: string; answer: string | null; points: number; max: number }>;
  criteria: Criterion[];
  owner_checks?: OwnerCheck[];
  score: { scores: Record<string, number>; interview_score: number | null; final_score: number | null; notes: string | null; decision: string | null; interviewer: string | null; updated_at: string; checks?: Record<string, string> } | null;
  linked: Array<{ id: string; role: string; status: string; score: number | null; created_at: string; referred_from: string | null }>;
  phone_enabled: boolean;
  ai_interview?: (Omit<AiInterviewData, 'answers'> & { answers: Array<Omit<AiInterviewData['answers'][number], 'audio_url' | 'video_url'> & { audio_key: string | null; video_key?: string | null }> }) | null;
  decision?: (Pick<DecisionRow, 'outcome' | 'send_email' | 'email_code' | 'subject' | 'sales_role' | 'send_after' | 'sent_at'>) | null;
}

// One candidate (migration 0173): contact, source, the answers with the points each earned, the knock-outs, the booked call,
// the rubric beside the call guide, the linked applications (a referral to another role, both ways), the decisions and Hire.
export default async function Candidate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  // REQ-1035: the call and the decision (Interview, the default) apart from what the candidate sent (Application)
  const tab = sp.tab === 'application' ? 'application' : 'interview';
  const { read, user } = await page(`/admin/hiring/${id}`);
  const x = await read<Detail>('hiring_application', { id });
  const a = x.application;
  const base = '/admin/hiring';
  const refresh = [base, `${base}/${id}`];
  const tel = a.phone ? a.phone.replace(/[^\d+]/g, '') : null;
  const portal = x.role.staff_kind === 'field' ? 'field staff' : 'assistant';
  const canScore = ['booked', 'interviewed', 'invited', 'no_show'].includes(a.status);
  // 0380: the AI interview, each recording on a signed link of an hour (0585: and each answer's video)
  const ai = x.ai_interview ?? null;
  let aiData: AiInterviewData | null = null;
  if (ai) {
    const keys = ai.answers.filter((w) => w.audio_key || w.video_key);
    const s = keys.length ? await (await import('@/integrations/storage')).storage() : null;
    const link = (k: string | null | undefined) => (k ? s!.signedDownloadUrl('documents', k, 3600).catch(() => null) : Promise.resolve(null));
    const urls = new Map(await Promise.all(keys.map(async (w) => [w.id, { audio: await link(w.audio_key), video: await link(w.video_key) }] as const)));
    aiData = { ...ai, answers: ai.answers.map((w) => ({ ...w, audio_url: urls.get(w.id)?.audio ?? null, video_url: urls.get(w.id)?.video ?? null })) };
  }
  // one-step Hire (0730): the onboarding steps once hired this way
  const onboarding = ['hired', 'interviewed', 'booked', 'invited', 'below_bar'].includes(a.status) ? await read<HireStatus>('hire_status', { id }).catch(() => null) : null;
  // REQ-639: who waits for the Admin's approval (or only for the WhatsApp step), for the checklist's next button
  const approval = onboarding?.user_id
    ? (await door<ApprovalRow[]>(user.id, 'ops_read', 'staff_onboarding_approvals', {}).catch(() => [] as ApprovalRow[])).find((r) => r.user_id === onboarding.user_id && !r.self) ?? null : null;
  // 0802: the hire's academy progress and gate (waive with a reason)
  const gate = onboarding?.user_id ? await read<GateState>('academy_gate_state', { user_id: onboarding.user_id }).catch(() => null) : null;
  const aiOpen = ai && !ai.live_call_at && (ai.state === 'sent' || ai.state === 'started' || ai.state === 'expired');
  // the calls of the same day in time order: Previous and Next go straight to the neighbour's rubric
  let prev: { id: string; full_name: string } | null = null; let next: { id: string; full_name: string } | null = null;
  if (a.slot_starts_at) {
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(a.slot_starts_at));
    const sch = await read<{ calls: Array<{ id: string; full_name: string; slot_starts_at: string | null }> }>('hiring_schedule', { day }).catch(() => null);
    const calls = (sch?.calls ?? []).filter((c) => c.slot_starts_at).sort((p1, p2) => String(p1.slot_starts_at).localeCompare(String(p2.slot_starts_at)));
    const i = calls.findIndex((c) => c.id === id);
    if (i >= 0) { prev = calls[i - 1] ?? null; next = calls[i + 1] ?? null; }
  }
  return (<>
    <PageHead record title={a.full_name} kicker={<><Link prefetch={false} className="link" href={base}>Hiring</Link> · {x.role.title}</>}
      purpose={<span data-testid="cand-status"><Badge s={['hired', 'interviewed', 'booked'].includes(a.status) ? 'published' : 'draft'}>{STATUS_WORDS[a.status] ?? a.status}</Badge>
        {a.status === 'referred' && a.referred_role ? ` to ${a.referred_role}` : ''}{a.rank ? ` · Rank ${a.rank} in ${x.role.short_title}` : ''}</span>}>
      <span className="adm-actions">
        {prev && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${base}/${prev.id}#rubric`} data-testid="cand-prev" title={prev.full_name}>Previous call</Link>}
        {next && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${base}/${next.id}#rubric`} data-testid="cand-next" title={next.full_name}>Next call: {next.full_name}</Link>}
        {/* REQ-569: Hire at the top once the AI interview is done (the form opens at the Hire card, filled in) */}
        {!a.purged && a.status !== 'hired' && !onboarding?.onboarding && ai && (ai.state === 'submitted' || ai.state === 'scored') &&
          <a className="btn btn--primary btn--sm" href="#hire" data-testid="cand-hire-top">Hire</a>}
        {ai && !ai.live_call_at && ['invited', 'interviewed'].includes(a.status) && <Act action="hiring_ai_live_call" payload={{ id }} label="Invite to a live call" variant={ai.recommendation === 'live_call' ? 'primary' : undefined} testId="cand-ai-live"
          refresh={refresh} done="Invited to a live call: the booking link is on its way." confirm={`Send ${a.full_name} the link to book a live call?`} />}
        {aiOpen && a.status === 'invited' && <Act action="hiring_ai_new_link" payload={{ id }} label="New interview link" testId="cand-ai-link" refresh={refresh} done="A new link is on its way: it works 7 days."
          confirm={`Email ${a.full_name} a new interview link (7 days)? The answers given are kept.`} />}
        {!a.purged && (a.status === 'hired' || (ai && (ai.state === 'submitted' || ai.state === 'scored'))) && <Act action="hiring_ai_redo" payload={{ id }} label="Redo the AI interview" variant="danger" testId="cand-ai-redo" refresh={refresh}
          done="Sent: a new video interview link (7 days). Their staff access, if any, has ended." confirm={`Redo ${a.full_name}'s AI interview? Any staff access ends now, the old interview is kept as history, and they get a new video interview link by email (7 days).`} />}
        {/* 5505 (REQ-063): the referral the screening sends by itself, in one click; the email's link opens the Sales form filled in */}
        {!a.purged && x.role.va_function !== 'sales' && ['new', 'below_bar', 'invited', 'declined', 'no_show'].includes(a.status) && a.email && <Act action="hiring_refer" payload={{ id }} label="Refer to Sales" testId="cand-refer-sales" refresh={refresh} done="Referred: the email with the Sales link is on its way." confirm={`Send ${a.full_name} the referral to the Sales role?`} />}
        {['below_bar', 'declined', 'referred', 'no_show'].includes(a.status) && <Act action="hiring_invite" payload={{ id }} label="Invite anyway" variant="primary" testId="cand-invite" refresh={refresh} done="Invited: the booking link is on its way." confirm={`Send ${a.full_name} the booking link?`} />}
        {['below_bar', 'invited', 'referred', 'no_show'].includes(a.status) && <Act action="hiring_decline" payload={{ id }} label="Decline" testId="cand-decline" refresh={refresh} done="Declined."
          fields={[{ name: 'email', label: 'Send the polite decline email', type: 'bool', value: true }, { name: 'reason', label: 'The requirement it names (optional: "This role needs ...")', type: 'text' }]} />}
        {a.status === 'booked' && <Act action="hiring_no_show" payload={{ id }} label="No show" testId="cand-noshow" refresh={refresh} done="Marked as a no-show." confirm="Mark this call as a no-show?" />}
        {['interviewed', 'no_show', 'booked'].includes(a.status) && <Act action="hiring_reject" payload={{ id }} label="Not hired" testId="cand-reject" refresh={refresh} done="Marked as not hired. No email is sent." confirm="Mark as not hired? No email is sent." />}
        {a.move_remote && <Act action="hiring_move_remote" payload={{ id }} label="Move to Remote Sales" testId="cand-move-remote" refresh={refresh} done="Moved: they have the Remote Sales link with their details." confirm={`Send ${a.full_name} to Remote Sales (in person needs the Toronto area)?`} />}
        {!['hired', 'withdrawn'].includes(a.status) && !a.purged && <Act action="hiring_withdraw" payload={{ id }} label="Withdrawn" testId="cand-withdraw" refresh={refresh} done="Marked as withdrawn." confirm="Mark as withdrawn (they no longer want the role)?" />}
      </span>
    </PageHead>
    <Tabs label="Candidate" current={`${base}/${id}${tab === 'application' ? '?tab=application' : ''}`} items={[[`${base}/${id}`, 'Interview'], [`${base}/${id}?tab=application`, 'Application']]} />
    {tab === 'application' ? <div className="stack-lg">
        {aiData && <AiInterview x={aiData} />}
        <Card title="Contact and source" testId="cand-contact">
          <Kv rows={[
            ['Email', a.email ? <a className="link" href={`mailto:${a.email}`}>{a.email}</a> : 'Removed'],
            ['Phone', tel ? <ContactButtons phone={a.phone} name={a.full_name} look="link" testId="cand-call">{a.phone}</ContactButtons> : '-'],
            ['Lives in', <span key="loc" data-testid="cand-location">{a.location ?? '-'}{a.location_area === 'outside' ? ' (outside the area)' : a.location_area === 'unknown' ? ' (not placed)' : ''}
              {a.location_mismatch ? <> <Badge s="needs_review">Mismatch</Badge></> : null}</span>],
            ['Phone and connection country', `${a.phone_country ?? '-'} / ${a.ip_country ?? '-'}`],
            ['Profile name', a.profile_name ?? '-'], ['Source', SOURCE_WORDS[a.source] ?? a.source],
            // 5135: applied from a salesperson's invite link
            ...(x.recruited_by ? [['Recruited by', <span key="rb" data-testid="cand-recruited-by">{x.recruited_by}</span>]] as Array<[string, ReactNode]> : []),
            ['Campaign', Object.entries(a.utm ?? {}).map(([k, v]) => `${k.replace('utm_', '')}: ${v}`).join(', ') || '-'], ['Applied', t(a.created_at)],
            ['Booking link', <a key="b" className="link" href={a.booking_url} rel="noopener" target="_blank">Open the candidate&apos;s booking page</a>]]} />
        </Card>
        <Card title={`Screening: ${a.score ?? '-'} of 100${a.score !== null ? (a.score >= a.pass_mark ? ' (passed)' : ` (pass mark ${a.pass_mark})`) : ''}`} testId="cand-breakdown">
          {a.knockouts.length > 0 && <p className="alert alert--error"><span><b>Knock-out:</b> {a.knockouts.join('; ')}</span></p>}
          <Table<R> order="the score, line by line" rows={x.breakdown as unknown as R[]} rowKey={(r) => String(r.key)} cols={[
            { key: 'label', label: 'Question', className: 'wrap' }, { key: 'answer', label: 'Answer', className: 'wrap', render: (r) => String(r.answer ?? (a.purged ? 'Removed' : '-')) },
            { key: 'points', label: 'Points', num: true, render: (r) => (Number(r.max) > 0 ? `${String(r.points)} / ${String(r.max)}` : '') }]} />
          {a.score_points !== null && <p className="small muted">{a.score_points} of {a.score_max} points.</p>}
        </Card>
        {x.linked.length > 0 && <Card title="Linked applications" testId="cand-linked">
          <Table<R> list="hiring-linked" rows={x.linked as unknown as R[]} rowKey={(r) => String(r.id)} cols={[
            { key: 'role', label: 'Role', render: (r) => <Link prefetch={false} className="link" href={`${base}/${String(r.id)}`}>{String(r.role)}</Link> },
            { key: 'how', label: 'Link', render: (r) => (r.id === a.referred_from ? 'Referred from this application' : r.referred_from === a.id ? 'Applied after our referral' : 'Same email') },
            { key: 'status', label: 'Status', render: (r) => STATUS_WORDS[String(r.status)] ?? String(r.status) }, { key: 'score', label: 'Score', num: true }, { key: 'created_at', label: 'Applied', render: (r) => d(r.created_at) }]} />
        </Card>}
        <Card title="Note (only Admins see it)" testId="cand-note">
          {a.note && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{a.note}</p>}
          <Act action="hiring_note" payload={{ id }} label={a.note ? 'Change the note' : 'Add a note'} refresh={refresh} done="Saved." fields={[{ name: 'note', label: 'Note', type: 'textarea', value: a.note ?? '' }]} />
        </Card>
      </div>
      : <div className="adm-grid adm-grid--2">
        <div className="stack-lg">
        <Card title={`Call${a.slot_starts_at ? `: ${fmtSlot(a.slot_starts_at)}` : ''}`} testId="cand-call-card">
          {a.slot_starts_at
            ? <p>{x.role.remote && <span className="small muted">{fmtSlot(a.slot_starts_at, MANILA)} in Manila. </span>}
                {a.mode === 'video' ? (a.meet_url?.includes('/call/i/') ? <Link prefetch={false} className="btn btn--primary btn--sm" href={`${base}/${id}/call`} data-testid="cand-join-call" data-guide="cand-join-call">Join the interview call</Link>
                  : a.meet_url ? <a className="btn btn--ghost btn--sm" href={a.meet_url} rel="noopener" target="_blank">Join the video call</a> : 'Video')
                  : tel ? <ContactButtons phone={a.phone} name={a.full_name} only="call" testId="cand-slot">Call {a.phone}</ContactButtons> : 'Phone'}</p>
            : <p className="muted small">No call booked{aiOpen && a.status === 'invited' ? ': the candidate has the AI interview link.' : a.status === 'invited' ? ': the candidate has the booking link.' : '.'}</p>}
        </Card>
        </div>
      <div className="stack-lg" id="rubric">
        <Card title="Interview rubric" testId="cand-rubric" aside={x.score?.updated_at ? <span className="small muted">Saved {t(x.score.updated_at)}{x.score.interviewer ? ` by ${x.score.interviewer}` : ''}</span> : undefined}>
          {ai?.recommendation && <p className="small" data-testid="cand-ai-hint">AI interview: recommends <b>{RECOMMENDATION_WORDS[ai.recommendation]}</b>{ai.interview_score !== null ? `, ${ai.interview_score} of 100` : ''}. You decide.</p>}
          {canScore || x.score
            ? <Rubric id={id} criteria={x.criteria} checks={x.owner_checks ?? []} screening={a.score} initial={x.score ? { scores: x.score.scores, notes: x.score.notes, decision: x.score.decision, checks: x.score.checks } : null} />
            : <p className="muted small">The rubric opens once the candidate has a call.</p>}
        </Card>
        {x.decision && <Card title="Decision email" testId="cand-decision">
          <p className="small" data-testid="cand-decision-line"><b>{DECISION_WORDS[x.decision.outcome] ?? x.decision.outcome}:</b> {x.decision.send_email || x.decision.outcome === 'sales_shortlist' ? emailLine(x.decision) : 'no email (turned off)'}.{' '}
            {x.decision.sent_at ? `Sent ${stop(t(x.decision.sent_at))}` : x.decision.send_after ? `Goes ${stop(t(x.decision.send_after))}` : 'Nothing is sent until you send the decision emails.'}{' '}
            <Link prefetch={false} className="link" href={`${base}?tab=emails`}>Emails to send</Link></p>
        </Card>}
        <Card title="Call guide (15 minutes)" testId="cand-guide">
          <ol className="cr-guide">{(x.role.call_guide.steps ?? []).map(([time, text]) => <li key={time}><b>{time}</b> {text}</li>)}</ol>
          <h3 className="d4">{x.role.short_title}: role questions</h3>
          <ul className="cr-guide">{(x.role.call_guide.questions ?? []).map(([q, good]) => <li key={q}>{q} <span className="muted small">Good: {good}</span></li>)}</ul>
          {x.role.test_task && <p className="small"><b>The paid test:</b> {x.role.test_task}</p>}
        </Card>
        {/* r35 (0970): one-step Hire from any stage, a referred candidate too (into the role chosen in the form; no booking link) */}
        {((a.status !== 'hired' && !a.purged) || onboarding?.onboarding) && <Card title={onboarding?.onboarding ? 'Onboarding' : 'Hire'} id="hire" testId="cand-hire">
          <Hire id={id} name={a.full_name} status={onboarding} approval={approval} />
        </Card>}
        {gate && gate.sections > 0 && <AcademyGateCard g={gate} refresh={refresh} link />}
        {a.status === 'hired' && !onboarding?.onboarding && <Card title="Hired" testId="cand-hire">
          <p className="small">Hired before one-step Hire: the staff agreement and the academy are on the {portal} page in Settings &gt; Staff.</p>
        </Card>}
      </div>
      </div>}
  </>);
}
