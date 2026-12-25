'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/components/Link';
import { DateInput } from '@/components/DateInput';
import { instantOfTorontoInput } from '@/lib/dates';
import { leadAct } from '@/server/actions/sales-leads';
import { ContactButtons } from '@/features/phone/QuoButtons';
import { placeCall } from '@/features/phone/voice';
import { LeadPhoneAccess } from './LeadPhone';
import { CALL_RESULTS, claimWords, contactLinks, FOLLOW_UPS, followUpAt, followUpFor, holdWords, OUTCOME_LABEL, OUTCOMES, type CallResult, type FollowUpKey, type LeadRow, type Outcome, type Person } from './model';

import { useNow } from '@/lib/use-toronto-now';
import { WhyDisabled } from '@/components/WhyDisabled';
type Msg = { ok: boolean; text: string } | null;

/** One lead's buttons: Claim or Unclaim, Call, Text and Email (each logged on the lead and extending the claim), a note,
 *  the call result with the next follow-up (REQ-1299), Mark handled, the outcome, and for an Admin Reassign. Phone-sized: the buttons wrap. */
export function LeadActions({ lead, admin, people, phonePeople, compact = false, base, offerHref, now: drawnAt }: { /** the server's clock when the page was drawn */ now: number; lead: Pick<LeadRow, 'id' | 'phone' | 'email' | 'claim' | 'hold' | 'handled_at' | 'outcome'> & Partial<Pick<LeadRow, 'assigned_name' | 'phone_unlocks' | 'phone_unlocked' | 'phone_ask_open' | 'claim_first' | 'call_first'>> & { assigned_to?: string | null; name?: string | null }; admin: boolean; people: Person[]; /** 2870: the Sales people an Admin can show the phone to (the lead page) */ phonePeople?: Person[]; compact?: boolean;
  /** the lead list on this portal: Save and next lead opens the next one there */ base?: string; /** a renter lead: the offer form filled in from it */ offerHref?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [panel, setPanel] = useState<'note' | 'outcome' | 'reassign' | 'reply' | 'result' | null>(null);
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
  // REQ-1299: one tap claims the lead and calls it; the call result form is then open for when the call ends
  const claimAndCall = () => start(async () => {
    const r = await leadAct('lead_claim', { lead: lead.id });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg(null); setPanel('result');
    void placeCall({ number: lead.phone!, name: lead.name, lead: lead.id });
    const c2 = await leadAct('lead_contact', { lead: lead.id, channel: 'call' });
    if (!c2.ok) setMsg({ ok: false, text: c2.message });
    router.refresh();
  });
  const saveResult = (p: Record<string, unknown>, next: boolean) => start(async () => {
    const r = await leadAct('lead_log_call', { lead: lead.id, ...p });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setPanel(null);
    if (!next || !base) { setMsg({ ok: true, text: 'Call result saved.' }); router.refresh(); return; }
    const n = await leadAct<{ lead: string | null }>('lead_next', { after: lead.id });
    if (n.ok && n.data.lead) { router.push(`${base}/${n.data.lead}`); return; }
    setMsg({ ok: true, text: `Call result saved. ${n.ok ? 'No open lead waiting: well done.' : n.message}` }); router.refresh();
  });
  // r40 hotfix: Call and Text go through the platform (the Call and Text buttons of every staff page): Sales sees the number
  // masked, and the old tel: link of the masked digits dialled nothing. Logged when the button itself is pressed (not the pop-up).
  const logOn = (channel: 'call' | 'text', tid: string) => blocked ? undefined : (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(`[data-testid="${tid}"]`)) { log(channel)(); if (channel === 'call') setPanel('result'); }
  };
  return (
    <div className="stack" style={{ gap: 'var(--s-2)' }} data-testid="lead-actions">
      {c.text && <p className={`small ${c.locked ? 'muted' : ''}`} data-testid="lead-claim">{c.text}</p>}
      {h.text && <p className={`small ${h.locked ? 'muted' : ''}`} data-testid="lead-hold" role="status">{h.text}</p>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        {!closed && claimFirst && links.call && lead.phone && <button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={claimAndCall} data-testid="lead-claim-call">Claim and call</button>}
        {!closed && !lead.claim && !lead.hold && <button type="button" className={`btn ${claimFirst && links.call ? 'btn--ghost' : 'btn--primary'} btn--sm`} disabled={pending} onClick={() => run('lead_claim', {})} data-testid="lead-claim-go">Claim</button>}
        {c.mine && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run('lead_unclaim', {}, 'Back in the pool.')} data-testid="lead-unclaim">Unclaim</button>}
        {admin && lead.claim && !c.mine && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run('lead_unclaim', { note: 'Released by an Admin' }, 'Released.')} data-testid="lead-release">Release</button>}
        {admin && lead.hold && h.text && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run('lead_hold_release', {}, 'Hold released.')} data-testid="lead-hold-release">Release hold</button>}
        {/* calls first, texts after (r37): Call leads; while the lead is held or claimed by someone else the links are off, with the reason */}
        {/* REQ-1299: Claim and call says it already, so the greyed-out buttons show only where there is no phone to call */}
        {claimFirst && (closed || !links.call) && (links.call || links.text || links.email) && <><span className="row" style={{ gap: 'var(--s-2)' }}>{links.call && <button type="button" className="btn btn--ghost btn--sm" disabled aria-describedby={`why-claim-${lead.id}`} data-testid="lead-call">Call</button>}{links.text && <button type="button" className="btn btn--quiet btn--sm" disabled aria-describedby={`why-claim-${lead.id}`} data-testid="lead-text">Text</button>}{links.email && <button type="button" className="btn btn--quiet btn--sm" disabled aria-describedby={`why-claim-${lead.id}`} data-testid="lead-email">Email</button>}</span><WhyDisabled id={`why-claim-${lead.id}`} why={CLAIM_FIRST} /></>}
        {!claimFirst && links.call && (h.locked && !admin ? <button type="button" className="btn btn--ghost btn--sm" disabled title={h.text ?? undefined} data-testid="lead-call">Call</button>
          : <span onClickCapture={logOn('call', 'lead-call')}><ContactButtons phone={lead.phone} name={lead.name} lead={lead.id} only="call" testId="lead" /></span>)}
        {!claimFirst && callFirst && links.text && <button type="button" className="btn btn--quiet btn--sm" disabled aria-describedby={`why-call-${lead.id}`} data-testid="lead-text">Text</button>}
        {!claimFirst && callFirst && links.email && <button type="button" className="btn btn--quiet btn--sm" disabled aria-describedby={`why-call-${lead.id}`} data-testid="lead-email">Email</button>}
        {callFirst && (links.text || links.email) && <WhyDisabled id={`why-call-${lead.id}`} why={CALL_FIRST} />}
        {!claimFirst && !callFirst && links.text && (h.locked && !admin ? <button type="button" className="btn btn--quiet btn--sm" disabled title={h.text ?? undefined} data-testid="lead-text">Text</button>
          : <span onClickCapture={logOn('text', 'lead-text')}><ContactButtons phone={lead.phone} name={lead.name} lead={lead.id} only="text" testId="lead" /></span>)}
        {/* REQ-1280: Email writes here and sends from CarmaCars; a mail-app link sent from the person's own mailbox */}
        {!claimFirst && !callFirst && links.email && <button type="button" className="btn btn--quiet btn--sm" disabled={pending || blocked || (h.locked && !admin)} title={h.locked && !admin ? h.text ?? undefined : undefined} onClick={() => setPanel(panel === 'reply' ? null : 'reply')} aria-expanded={panel === 'reply'} data-testid="lead-email">Email</button>}
        {!closed && !claimFirst && links.call && <button type="button" className="btn btn--ghost btn--sm" disabled={pending || blocked} onClick={() => setPanel(panel === 'result' ? null : 'result')} aria-expanded={panel === 'result'} data-testid="lead-result">Call result</button>}
        {offerHref && !closed && !claimFirst && !callFirst && !blocked && <Link prefetch={false} className="btn btn--ghost btn--sm" href={offerHref} data-testid="lead-offer">Send an offer</Link>}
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
      {panel === 'result' && !closed && <CallResultForm id={lead.id} pending={pending} next={!!base} onSave={saveResult} />}
      {panel === 'outcome' && <OutcomeForm id={lead.id} pending={pending} onSave={(p) => run('lead_outcome', p, 'Saved.')} />}
      {panel === 'reassign' && <form className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }} onSubmit={(e) => { e.preventDefault(); run('lead_reassign', { to: String(new FormData(e.currentTarget).get('to') ?? '') }, 'Reassigned.'); }}>
        <label className="vh" htmlFor={`lr-${lead.id}`}>Give the lead to</label>
        <select className="input" id={`lr-${lead.id}`} name="to" required defaultValue=""><option value="" disabled>Give it to</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <button className="btn btn--primary btn--sm" type="submit" disabled={pending}>Reassign</button></form>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </div>
  );
}

/** REQ-1299: how the call went, a note and when to call back, saved in one step; Save and next lead opens the next one. */
function CallResultForm({ id, pending, next, onSave }: { id: string; pending: boolean; next: boolean; onSave: (p: Record<string, unknown>, next: boolean) => void }) {
  const [r, setR] = useState<CallResult | null>(null);
  const [k, setK] = useState<FollowUpKey>('none');
  const [at, setAt] = useState('');
  const [err, setErr] = useState<string | null>(null);
  // the call window sits at the bottom of the screen: the form goes to the top, so its choices are not under it
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.scrollIntoView({ block: 'start' }); }, []);
  return (
    <form ref={form} className="stack sl-result" data-testid="lead-result-form" onSubmit={(e) => {
      e.preventDefault();
      if (!r) { setErr('Choose how the call went.'); return; }
      const due = r === 'not_interested' ? null : followUpAt(k, instantOfTorontoInput(at));
      if (k === 'pick' && !due && r !== 'not_interested') { setErr('Pick the day and time to call back.'); return; }
      setErr(null);
      onSave({ result: r, note: String(new FormData(e.currentTarget).get('note') ?? ''), follow_up: due }, (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'next');
    }}>
      <fieldset className="sl-choice"><legend className="small">How did the call go?</legend>
        {CALL_RESULTS.map(([v, l]) => <label key={v}><input type="radio" name={`lcr-${id}`} checked={r === v} onChange={() => { setR(v); setK(followUpFor(v)); setErr(null); }} /><span>{l}</span></label>)}</fieldset>
      <label className="small" htmlFor={`lcn-${id}`}>What they said (optional)</label>
      <textarea className="input" id={`lcn-${id}`} name="note" rows={2} maxLength={900} />
      {r !== 'not_interested' && <fieldset className="sl-choice"><legend className="small">Call back</legend>
        {FOLLOW_UPS.map(([v, l]) => <label key={v}><input type="radio" name={`lcf-${id}`} checked={k === v} onChange={() => { setK(v); setErr(null); }} /><span>{l}</span></label>)}</fieldset>}
      {r !== 'not_interested' && k === 'pick' && <><label className="small" htmlFor={`lca-${id}`}>Day and time (Toronto)</label><DateInput className="input" id={`lca-${id}`} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></>}
      {err && <p className="alert alert--error small" role="alert"><span>{err}</span></p>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        {next && <button className="btn btn--primary btn--sm" type="submit" value="next" disabled={pending} data-testid="lead-result-next">Save and next lead</button>}
        <button className={`btn ${next ? 'btn--ghost' : 'btn--primary'} btn--sm`} type="submit" value="save" disabled={pending} data-testid="lead-result-save">Save</button></div>
    </form>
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

/** Next lead: a follow-up that is due first, else the oldest hot lead nobody holds. It is claimed and opens. */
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
