import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import type { ReactNode } from 'react';
import './sales-leads.css';
import { Card, Kv, PageHead, t, $ } from '@/features/admin/ui';
import { LeadActions, NextLead } from './LeadActions';
import { CHANNEL_LABEL, HISTORY_LABEL, OUTCOME_LABEL, stateOf, TYPE_LABEL, type LeadContext, type LeadDetail } from './model';
import { RenterContext } from './RenterContext';
import { PhoneValue } from './LeadPhone';
import { SourceCard } from './LeadSource';
import { LeadDuplicates } from './LeadDuplicates';
import { SalesSteps } from './SalesSteps';
import { LeadHeat } from './LeadHeat';
import { OwnerLeadSteps } from './OwnerLeadSteps';

const FORM_LABEL: Record<string, string> = { topic: 'Topic', booking_number: 'Booking', vehicle: 'Car', car: 'Car', pickup: 'Pickup', return: 'Return', pickup_at: 'Pickup', return_at: 'Return',
  budget: 'Budget', timeline: 'When', ownership: 'Ownership', year: 'Year', make: 'Make', model: 'Model', km: 'Kilometres', note: 'Note' };

/** One lead (the page every new-lead alert opens): who, the source in plain words, the form text or the chat transcript, the
 *  calls, every contact logged, the claim history, and the buttons. `base` is the list on this portal. */
export function LeadPage({ d, base, chatHref, context, intent, renterLink = true }: { /** 1506: what the person said and did, under who they are and the buttons */ intent?: ReactNode; d: LeadDetail; base: string; chatHref: string | null; /** 2411: the whole person behind the lead */ context?: LeadContext | null; renterLink?: boolean }) {
  const now = new Date().getTime();
  const form = Object.entries(d.form ?? {}).filter(([, v]) => v);
  return (
    <>
      <PageHead record title={d.name ?? d.phone ?? d.email ?? 'Lead'} kicker={<>{TYPE_LABEL[d.type]} lead · {d.source}</>} purpose={`${stateOf(d)}. Received ${t(d.created_at)}`}>
        <Link prefetch={false} className="btn btn--ghost btn--sm" href={base}>All leads</Link>
        <NextLead base={base} />
      </PageHead>
      {intent}
      <div className="stack" data-testid="lead-page" data-lead={d.id}>
        <LeadHeat hot={d.hot} live={d.live ?? false} reasons={d.reasons ?? []} />
        {(d.duplicates?.length ?? 0) > 0 && <Card title={`Possible duplicate${d.duplicates!.length === 1 ? '' : 's'} (${d.duplicates!.length})`} testId="lead-duplicates-card"><LeadDuplicates lead={d.id} rows={d.duplicates!} base={base} now={now} /></Card>}
        <Card title="Contact">
          <Kv rows={[['Name', d.name ?? ''], ['Phone', <PhoneValue key="p" phone={d.phone} />], ['Email', d.email ?? <span className="muted">none</span>], ['Source', <b key="s" data-testid="lead-source">{d.source}</b>],
            ...(d.vehicle ? [['Car', d.vehicle] as [string, string]] : []), ...(d.value_cents ? [['Value', $(d.value_cents)] as [string, string]] : []),
            ...(d.assigned_name ? [['Assigned to', `${d.assigned_name}${d.admin_assigned ? ' (by an Admin)' : ''}`] as [string, string]] : []),
            ...(d.helped_by?.length ? [['Helped by', <span key="hb" data-testid="lead-helped-by">{d.helped_by.map((h) => `${h.name} (${h.what.join(', ')})`).join('; ')}</span>] as [string, React.ReactNode]] : []),
            ...(d.follow_up && !d.handled_at ? [['Call back', <span key="fu" data-testid="lead-follow-up">{t(d.follow_up.due_at)}{d.follow_up.mine ? '' : ` (${d.follow_up.by})`}{d.follow_up.note ? `: ${d.follow_up.note}` : ''}</span>] as [string, React.ReactNode]] : []),
            ...(d.outcome ? [['Outcome', `${OUTCOME_LABEL[d.outcome]}${d.outcome_reason ? `: ${d.outcome_reason}` : ''}${d.outcome_by ? ` (${d.outcome_by})` : ''}${d.won_booking ? `, booking ${d.won_booking}` : ''}`] as [string, string]] : [])]} />
          <LeadActions lead={d} admin={d.admin} people={d.people} phonePeople={d.phone_people} now={now} base={base} offerHref={d.type === 'renter' ? `${base.replace(/sales-leads.*$/, '')}offers/new?lead=${d.id}` : undefined} />
        </Card>
        {intent}
        {!d.admin && <SalesSteps />}
        {d.type === 'owner' && !d.handled_at && <OwnerLeadSteps lead={d.id} steps={d.owner_steps ?? {}} portal={base.startsWith('/admin') ? '/admin' : '/staff'} />}
        {context && <Card title="The person: everything we know" testId="lead-person"><RenterContext c={context} portal={base.startsWith('/admin') ? '/admin' : '/staff'} renterLink={renterLink} /></Card>}
        {(d.message || form.length > 0) && <Card title="What they wrote" testId="lead-form">
          {d.message && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{d.message}</p>}
          {form.length > 0 && <Kv rows={form.map(([k, v]) => [FORM_LABEL[k] ?? k, v])} />}
          {d.source_url && <p className="small muted" style={{ overflowWrap: 'anywhere' }}>From {d.source_url}</p>}
        </Card>}
        {(d.merged?.length ?? 0) > 0 && <Card title={`Also wrote (${d.merged!.length} merged)`} testId="lead-merged">
          <ul className="stack small" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{newestFirst(d.merged!, 'received_at').map((m) => (
            <li key={m.id}><b>{m.source}</b> <span className="muted">{t(m.received_at)}{m.auto ? ' · merged automatically' : ''}</span>
              {m.message && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 'var(--s-1) 0 0' }}>{m.message}</p>}
              {m.form && Object.keys(m.form).length > 0 && <Kv rows={Object.entries(m.form).filter(([k, v]) => v && typeof v !== 'object' && k !== 'form').map(([k, v]) => [FORM_LABEL[k] ?? k, String(v)])} />}</li>))}</ul>
        </Card>}
        <SourceCard t={d.traffic} />
        {d.transcript.length > 0 && <Card title="Live chat" testId="lead-transcript" aside={chatHref ? <Link prefetch={false} className="link small" href={chatHref}>Open the chat</Link> : undefined}>
          <ol className="sl-transcript">{/* order: a chat reads oldest first */ d.transcript.map((m, i) => <li key={i} className="small"><b>{m.from === 'visitor' ? 'Visitor' : m.from === 'ai' ? 'Assistant' : 'Staff'}</b> <span className="muted">{t(m.at)}</span><br />{m.text}</li>)}</ol>
        </Card>}
        {d.calls.length > 0 && <Card title="Calls and texts">
          <ul className="stack small" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{newestFirst(d.calls, 'at').map((c, i) => <li key={i}>{t(c.at)}: {c.missed ? 'Missed call' : `${c.kind === 'call' ? 'Call' : 'Text'} ${c.direction === 'in' ? 'from them' : 'to them'}`}{c.text ? `. ${c.text}` : ''}</li>)}</ul>
        </Card>}
        <Card title="Contacts logged" testId="lead-contacts">
          {d.contacts.length ? <ul className="stack small" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{newestFirst(d.contacts, 'at').map((c, i) => <li key={i}>{t(c.at)}: <b>{CHANNEL_LABEL[c.channel] ?? c.channel}</b> by {c.by}{c.note ? `. ${c.note}` : ''}</li>)}</ul>
            : <p className="small muted">Nothing logged yet. Call, Text and Email log themselves.</p>}
        </Card>
        <Card title="Claim history" testId="lead-history">
          {d.history.length ? <ul className="stack small" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{newestFirst(d.history, 'at').map((h, i) => <li key={i}>{t(h.at)}: {HISTORY_LABEL[h.action] ?? h.action} {h.who}{h.by ? ` by ${h.by}` : ''}{h.note ? ` (${h.note})` : ''}</li>)}</ul>
            : <p className="small muted">Nobody has claimed it yet.</p>}
        </Card>
      </div>
    </>
  );
}
