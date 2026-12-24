'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { leadAct } from '@/server/actions/sales-leads';
import { ContactButtons } from '@/features/phone/QuoButtons';
import { LeadPhoneAccess } from './LeadPhone';
import { claimWords, contactLinks, holdWords, OUTCOME_LABEL, OUTCOMES, type LeadRow, type Outcome, type Person } from './model';

import { useNow } from '@/lib/use-toronto-now';
import { WhyDisabled } from '@/components/WhyDisabled';
type Msg = { ok: boolean; text: string } | null;

/** One lead's buttons: Claim or Unclaim, Call, Text and Email (each logged on the lead and extending the claim), a note,
 *  Mark handled, the outcome, and for an Admin Reassign. Phone-sized: the buttons wrap. */
export function LeadActions({ lead, admin, people, phonePeople, compact = false, now: drawnAt }: { /** the server's clock when the page was drawn */ now: number; lead: Pick<LeadRow, 'id' | 'phone' | 'email' | 'claim' | 'hold' | 'handled_at' | 'outcome'> & Partial<Pick<LeadRow, 'assigned_name' | 'phone_unlocks' | 'phone_unlocked' | 'phone_ask_open' | 'claim_first' | 'call_first'>> & { assigned_to?: string | null; name?: string | null }; admin: boolean; people: Person[]; /** 2870: the Sales people an Admin can show the phone to (the lead page) */ phonePeople?: Person[]; compact?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [panel, setPanel] = useState<'note' | 'outcome' | 'reassign' | 'reply' | null>(null);
  const now = useNow(drawnAt);
  const c = claimWords(lead.claim, now);
  const h = holdWords(lead.hold, now);
  const blocked = (c.locked || h.locked) && !admin;   // another person's claim, or a hold Sales may not work through
  const links = contactLinks(lead);
  // 5770 (REQ-562): Sales claims a lead before calling, texting or emailing it (the database refuses otherwise)
  const claimFirst = Boolean(lead.claim_first) && !admin && !c.locked && !h.locked;
  const CLAIM_FIRST = 'Claim this lead first, then call, text or email them.';
  // 6400 (REQ-869): Call first; Text and Email come on after one call attempt (an unanswered call counts)
  const callFirst = Boolean(lead.call_first) && !admin && !claimFirst && !c.locked && !h.locked;
  const CALL_FIRST = 'Call them first. An attempt counts, even if they do not answer. Then Text and Email come on.';
  const closed = Boolean(lead.handled_at) || lead.outcome === 'won' || lead.outcome === 'lost';
  const run = (action: string, p: Record<string, unknown>, ok?: string) => start(async () => {
    const r = await leadAct(action, { lead: lead.id, ...p });
    setMsg(r.ok ? (ok ? { ok: true, text: ok } : null) : { ok: false, text: r.message });
    if (r.ok) { setPanel(null); router.refresh(); }
  });
  // the phone or text app opens at once; the contact is logged beside it (an email is logged when it is sent)
  const log = (channel: 'call' | 'text') => () => { void leadAct('lead_contact', { lead: lead.id, channel }).then((r) => { if (!r.ok) setMsg({ ok: false, text: r.message }); else router.refresh(); }); };
  // r40 hotfix: Call and Text go through the platform (the Call and Text buttons of every staff page): Sales sees the number
  // masked, and the old tel: link of the masked digits dialled nothing. Logged when the button itself is pressed (not the pop-up).
  const logOn = (channel: 'call' | 'text', tid: string) => blocked ? undefined : (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(`[data-testid="${tid}"]`)) log(channel)();
  };
  return (
    <div className="stack" style={{ gap: 'var(--s-2)' }} data-testid="lead-actions">
      {c.text && <p className={`small ${c.locked ? 'muted' : ''}`} data-testid="lead-claim">{c.text}</p>}
      {h.text && <p className={`small ${h.locked ? 'muted' : ''}`} data-testid="lead-hold" role="status">{h.text}</p>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        {!closed && !lead.claim && !lead.hold && <button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={() => run('lead_claim', {})} data-testid="lead-claim-go">Claim</button>}
        {c.mine && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run('lead_unclaim', {}, 'Back in the pool.')} data-testid="lead-unclaim">Unclaim</button>}
        {admin && lead.claim && !c.mine && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run('lead_unclaim', { note: 'Released by an Admin' }, 'Released.')} data-testid="lead-release">Release</button>}
        {admin && lead.hold && h.text && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run('lead_hold_release', {}, 'Hold released.')} data-testid="lead-hold-release">Release hold</button>}
        {/* calls first, texts after (r37): Call leads; while the lead is held or claimed by someone else the links are off, with the reason */}
        {claimFirst && (links.call || links.text || links.email) && <><span className="row" style={{ gap: 'var(--s-2)' }}>{links.call && <button type="button" className="btn btn--ghost btn--sm" disabled aria-describedby={`why-claim-${lead.id}`} data-testid="lead-call">Call</button>}{links.text && <button type="button" className="btn btn--quiet btn--sm" disabled aria-describedby={`why-claim-${lead.id}`} data-testid="lead-text">Text</button>}{links.email && <button type="button" className="btn btn--quiet btn--sm" disabled aria-describedby={`why-claim-${lead.id}`} data-testid="lead-email">Email</button>}</span><WhyDisabled id={`why-claim-${lead.id}`} why={CLAIM_FIRST} /></>}
        {!claimFirst && links.call && (h.locked && !admin ? <button type="button" className="btn btn--ghost btn--sm" disabled title={h.text ?? undefined} data-testid="lead-call">Call</button>
          : <span onClickCapture={logOn('call', 'lead-call')}><ContactButtons phone={lead.phone} name={lead.name} lead={lead.id} only="call" testId="lead" /></span>)}
        {!claimFirst && callFirst && links.text && <button type="button" className="btn btn--quiet btn--sm" disabled aria-describedby={`why-call-${lead.id}`} data-testid="lead-text">Text</button>}
        {!claimFirst && callFirst && links.email && <button type="button" className="btn btn--quiet btn--sm" disabled aria-describedby={`why-call-${lead.id}`} data-testid="lead-email">Email</button>}
        {callFirst && (links.text || links.email) && <WhyDisabled id={`why-call-${lead.id}`} why={CALL_FIRST} />}
        {!claimFirst && !callFirst && links.text && (h.locked && !admin ? <button type="button" className="btn btn--quiet btn--sm" disabled title={h.text ?? undefined} data-testid="lead-text">Text</button>
          : <span onClickCapture={logOn('text', 'lead-text')}><ContactButtons phone={lead.phone} name={lead.name} lead={lead.id} only="text" testId="lead" /></span>)}
        {/* REQ-1280: Email writes here and sends from CarmaCars; a mail-app link sent from the person's own mailbox */}
        {!claimFirst && !callFirst && links.email && <button type="button" className="btn btn--quiet btn--sm" disabled={pending || blocked || (h.locked && !admin)} title={h.locked && !admin ? h.text ?? undefined : undefined} onClick={() => setPanel(panel === 'reply' ? null : 'reply')} aria-expanded={panel === 'reply'} data-testid="lead-email">Email</button>}
        {!compact && <><button type="button" className="btn btn--ghost btn--sm" disabled={pending || blocked} onClick={() => setPanel(panel === 'note' ? null : 'note')} data-testid="lead-note" aria-describedby="why-leadactions-51">Note</button><WhyDisabled id="why-leadactions-51" why={((blocked)) ? (h.text ?? 'Another person is working this lead: ask an Admin') : null} /></>}
        {!closed && <><button type="button" className="btn btn--ghost btn--sm" disabled={pending || blocked} onClick={() => run('lead_handled', {}, 'Marked handled.')} data-testid="lead-handled" aria-describedby="why-leadactions-52">Mark handled</button><WhyDisabled id="why-leadactions-52" why={((blocked)) ? (h.text ?? 'Another person is working this lead: ask an Admin') : null} /></>}
        {lead.handled_at && lead.outcome !== 'won' && lead.outcome !== 'lost' && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run('lead_handled', { undo: true }, 'Open again.')}>Open again</button>}
        <><button type="button" className="btn btn--ghost btn--sm" disabled={pending || blocked} onClick={() => setPanel(panel === 'outcome' ? null : 'outcome')} data-testid="lead-outcome" aria-describedby="why-leadactions-54">Outcome</button><WhyDisabled id="why-leadactions-54" why={((blocked)) ? (h.text ?? 'Another person is working this lead: ask an Admin') : null} /></>
        {admin && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => setPanel(panel === 'reassign' ? null : 'reassign')} data-testid="lead-reassign">Reassign</button>}
        {/* 1151: back to the salesperson who brought or last had it (else the pool) */}
        {admin && (lead.claim || lead.assigned_to) && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run('lead_return', {}, 'Returned to the previous owner.')} data-testid="lead-return">Return lead to previous owner</button>}
      </div>
      {/* 2870: an Admin shows this lead's phone to a salesperson; Sales asks for it */}
      <LeadPhoneAccess lead={{ ...lead, assigned_to: lead.assigned_to ?? null, assigned_name: lead.assigned_name ?? null }} admin={admin} people={phonePeople} compact={compact} />
      {panel === 'note' && <form className="stack" onSubmit={(e) => { e.preventDefault(); const note = String(new FormData(e.currentTarget).get('note') ?? ''); run('lead_contact', { channel: 'note', note }, 'Note saved.'); }}>
        <label className="small" htmlFor={`ln-${lead.id}`}>Note</label>
        <textarea className="input" id={`ln-${lead.id}`} name="note" rows={2} maxLength={1000} required />
        <button className="btn btn--primary btn--sm" type="submit" disabled={pending}>Save note</button></form>}
      {panel === 'reply' && <form className="stack" data-testid="lead-reply-form" onSubmit={(e) => { e.preventDefault(); const body = String(new FormData(e.currentTarget).get('body') ?? ''); run('lead_reply', { body }, 'Sent. The reply is on the lead.'); }}>
        <label className="small" htmlFor={`lq-${lead.id}`}>Reply by email</label>
        <textarea className="input" id={`lq-${lead.id}`} name="body" rows={8} maxLength={20000} required defaultValue={`Thanks for writing to CarmaCars. `} />
        <p className="small muted">It sends from hello@carmacars.ca, never from your own email, and their answer comes back to CarmaCars. Only our own number and carmacars.ca addresses may go in it.</p>
        <button className="btn btn--primary btn--sm" type="submit" disabled={pending}>Send reply</button></form>}
      {panel === 'outcome' && <OutcomeForm id={lead.id} pending={pending} onSave={(p) => run('lead_outcome', p, 'Saved.')} />}
      {panel === 'reassign' && <form className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }} onSubmit={(e) => { e.preventDefault(); run('lead_reassign', { to: String(new FormData(e.currentTarget).get('to') ?? '') }, 'Reassigned.'); }}>
        <label className="vh" htmlFor={`lr-${lead.id}`}>Give the lead to</label>
        <select className="input" id={`lr-${lead.id}`} name="to" required defaultValue=""><option value="" disabled>Give it to</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <button className="btn btn--primary btn--sm" type="submit" disabled={pending}>Reassign</button></form>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </div>
  );
}

function OutcomeForm({ id, pending, onSave }: { id: string; pending: boolean; onSave: (p: Record<string, unknown>) => void }) {
  const [o, setO] = useState<Outcome>('contacted');
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); onSave({ outcome: o, reason: f.get('reason') ?? '', booking: f.get('booking') ?? '' }); }}>
      <label className="small" htmlFor={`lo-${id}`}>Outcome</label>
      <select className="input" id={`lo-${id}`} value={o} onChange={(e) => setO(e.target.value as Outcome)}>{OUTCOMES.map((x) => <option key={x} value={x}>{OUTCOME_LABEL[x]}</option>)}</select>
      {o === 'lost' && <><label className="small" htmlFor={`lw-${id}`}>Why it was lost</label><input className="input" id={`lw-${id}`} name="reason" maxLength={300} required /></>}
      {o === 'won' && <><label className="small" htmlFor={`lb-${id}`}>Booking number (optional)</label><input className="input" id={`lb-${id}`} name="booking" maxLength={40} /></>}
      <button className="btn btn--primary btn--sm" type="submit" disabled={pending}>Save outcome</button>
    </form>
  );
}

/** Next lead: claims the oldest hot lead nobody holds and opens it. */
export function NextLead({ base, type }: { base: string; type?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
      <button type="button" className="btn btn--primary btn--sm" disabled={pending} data-testid="lead-next"
        onClick={() => start(async () => { const r = await leadAct<{ lead: string | null }>('lead_next', type ? { type } : {}); if (!r.ok) { setMsg(r.message); return; } if (!r.data.lead) { setMsg('No open lead waiting: well done.'); return; } router.push(`${base}/${r.data.lead}`); })}>Next lead</button>
      {msg && <span className="small" role="status">{msg}</span>}
    </span>
  );
}
