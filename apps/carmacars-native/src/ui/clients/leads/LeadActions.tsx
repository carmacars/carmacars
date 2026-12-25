import { useContext, useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Button, Field, Small, Wrap } from '@/ui/kit';
import { RowMore } from '@/ui/screen/place';
import { RowButton } from '../common/parts';
import type { ClientComp } from '../types';
import { ContactButtons } from './contact';
import { LeadPhoneAccess } from './LeadPhone';
import { WhenField } from '@/ui/inputs';
import { torontoInstant } from '@/logic/renter/shared';
import { CALL_RESULTS, claimWords, contactLinks, FOLLOW_UPS, followUpAt, followUpFor, holdWords, OUTCOME_LABEL, OUTCOMES, type CallResult, type FollowUpKey, type LeadRow, type Outcome, type Person } from './model';
import { Choice, MsgLine, useLeads, Why, type Msg } from './parts';

// web/src/features/sales-leads/LeadActions.tsx. One lead's buttons: Claim or Unclaim, Call, Text and Email (each logged on
// the lead and extending the claim), a note,
// the call result with the next follow-up (REQ-1299), Mark handled, the outcome, and for an Admin Reassign.
type Lead = Pick<LeadRow, 'id' | 'phone' | 'email' | 'claim' | 'hold' | 'handled_at' | 'outcome'> & Partial<Pick<LeadRow, 'assigned_name' | 'phone_unlocks' | 'phone_unlocked' | 'phone_ask_open' | 'claim_first' | 'call_first'>>
  & { assigned_to?: string | null; name?: string | null };
type Props = { lead: Lead; admin: boolean; people: Person[]; phonePeople?: Person[]; compact?: boolean; base?: string; offerHref?: string };
const CLAIM_FIRST = 'Claim this lead first, then call, text or email them.';
const CALL_FIRST = 'Call them first. An attempt counts, even if they do not answer. Then Text and Email come on.';

export const LeadActions: ClientComp<Props> = ({ p: { lead, admin, people, phonePeople, compact = false, base, offerHref }, ctx }) => {
  const leads = useLeads();
  const [pending, setPending] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [panel, setPanel] = useState<'note' | 'outcome' | 'reassign' | 'reply' | 'result' | null>(null);
  const [note, setNote] = useState('');
  const [reply, setReply] = useState('Thanks for writing to CarmaCars. ');
  const [to, setTo] = useState('');
  // in a list the less used ones wait behind the row's "..."
  const all = useContext(RowMore) !== false;
  const c = claimWords(lead.claim);
  const h = holdWords(lead.hold);
  const blocked = (c.locked || h.locked) && !admin;
  const links = contactLinks(lead);
  // 5770 (REQ-562): Sales claims a lead before calling, texting or emailing it
  const claimFirst = Boolean(lead.claim_first) && !admin && !c.locked && !h.locked;
  // 6400 (REQ-869): Text and Email wait for one call attempt
  const callFirst = Boolean(lead.call_first) && !admin && !claimFirst && !c.locked && !h.locked;
  const closed = Boolean(lead.handled_at) || lead.outcome === 'won' || lead.outcome === 'lost';
  const why = blocked ? (h.text ?? 'Another person is working this lead: ask an Admin') : null;
  const run = async (action: string, p: Record<string, unknown>, ok?: string) => {
    setPending(action);
    const r = await leads.lead(action, { lead: lead.id, ...p });
    setPending(null);
    setMsg(r.ok ? (ok ? { ok: true, text: ok } : null) : { ok: false, text: r.message });
    if (r.ok) { setPanel(null); setNote(''); setReply('Thanks for writing to CarmaCars. '); ctx.reload(); }
  };
  // the contact is logged beside the call or text (an email is logged when it is sent)
  const log = (channel: 'call' | 'text') => { void leads.lead('lead_contact', { lead: lead.id, channel }).then((r) => { if (!r.ok) setMsg({ ok: false, text: r.message }); else ctx.reload(); }); };
  // REQ-1299: one tap claims the lead, then calls it (the claim's answer decides)
  const claim = async () => {
    const r = await leads.lead('lead_claim', { lead: lead.id });
    if (!r.ok) setMsg({ ok: false, text: r.message });
    return r.ok;
  };
  const called = () => { setPanel('result'); log('call'); };
  const saveResult = async (p: Record<string, unknown>, next: boolean) => {
    setPending('lead_log_call');
    const r = await leads.lead('lead_log_call', { lead: lead.id, ...p });
    if (!r.ok) { setPending(null); setMsg({ ok: false, text: r.message }); return; }
    const n = next ? await leads.lead<{ lead: string | null }>('lead_next', { after: lead.id }) : null;
    setPending(null); setPanel(null);
    if (n?.ok && n.data.lead && base) { ctx.open(`${base}/${n.data.lead}`); return; }
    setMsg({ ok: true, text: `Call result saved.${n ? ` ${n.ok ? 'No open lead waiting: well done.' : n.message}` : ''}` }); ctx.reload();
  };
  const off = (label: string, testID: string, variant: 'outline' | 'ghost') => <RowButton label={label} variant={variant} disabled onPress={() => undefined} hint={claimFirst ? CLAIM_FIRST : callFirst ? CALL_FIRST : h.text ?? undefined} testID={testID} />;
  const busy = (a: string) => pending === a;

  return (
    <View testID="lead-actions" style={{ width: '100%' }}>
      {c.text ? <Small style={c.locked ? undefined : { color: color.ink }}>{c.text}</Small> : null}
      {h.text ? <Text accessibilityLiveRegion="polite" style={[type.small, !h.locked && { color: color.ink }]}>{h.text}</Text> : null}
      <Wrap style={{ marginTop: space.sm }}>
        {!closed && !lead.claim && !lead.hold ? <RowButton label="Claim" busy={busy('lead_claim')} disabled={!!pending} onPress={() => void run('lead_claim', {})} testID="lead-claim-go" /> : null}
        {c.mine ? <RowButton label="Unclaim" variant="outline" busy={busy('lead_unclaim')} disabled={!!pending} onPress={() => void run('lead_unclaim', {}, 'Back in the pool.')} testID="lead-unclaim" /> : null}
        {admin && lead.claim && !c.mine ? <RowButton label="Release" variant="outline" busy={busy('lead_unclaim')} disabled={!!pending} onPress={() => void run('lead_unclaim', { note: 'Released by an Admin' }, 'Released.')} testID="lead-release" /> : null}
        {admin && lead.hold && h.text ? <RowButton label="Release hold" variant="outline" busy={busy('lead_hold_release')} disabled={!!pending} onPress={() => void run('lead_hold_release', {}, 'Hold released.')} testID="lead-hold-release" /> : null}
        {/* calls first, texts after: while the lead is held or claimed by someone else the buttons are off, with the reason */}
        {links.call && lead.phone && !closed && claimFirst ? <ContactButtons key="call" phone={lead.phone} name={lead.name} lead={lead.id} only="call" label="Claim and call" before={claim} onUsed={called} /> : null}
        {claimFirst ? (links.call && !closed) ? null : (<>
          {links.text ? off('Text', 'lead-text', 'ghost') : null}
          {links.email ? off('Email', 'lead-email', 'ghost') : null}
        </>) : (<>
          {links.call && lead.phone ? (h.locked && !admin ? off('Call', 'lead-call', 'outline') : <ContactButtons key="call" phone={lead.phone} name={lead.name} lead={lead.id} only="call" onUsed={blocked ? undefined : called} />) : null}
          {links.text && lead.phone ? ((h.locked && !admin) || callFirst ? off('Text', 'lead-text', 'ghost') : <ContactButtons phone={lead.phone} name={lead.name} lead={lead.id} only="text" onUsed={blocked ? undefined : () => log('text')} />) : null}
          {/* REQ-1280: Email writes here and sends from CarmaCars; a mail-app link sent from the person's own mailbox */}
          {links.email ? ((h.locked && !admin) || callFirst ? off('Email', 'lead-email', 'ghost')
            : <RowButton label="Email" variant="outline" disabled={!!pending || blocked} hint={why ?? undefined} onPress={() => setPanel(panel === 'reply' ? null : 'reply')} testID="lead-email" />) : null}
        </>)}
        {all ? <>{!closed && !claimFirst && links.call ? <RowButton label="Call result" variant="outline" disabled={!!pending || blocked} hint={why ?? undefined} onPress={() => setPanel(panel === 'result' ? null : 'result')} testID="lead-result" /> : null}
        {offerHref && !closed && !claimFirst && !callFirst && !blocked ? <RowButton label="Send an offer" variant="outline" onPress={() => ctx.open(offerHref)} testID="lead-offer" /> : null}
        {!compact ? <RowButton label="Note" variant="outline" disabled={!!pending || blocked} hint={why ?? undefined} onPress={() => setPanel(panel === 'note' ? null : 'note')} testID="lead-note" /> : null}
        {!closed ? <RowButton label="Mark handled" variant="outline" busy={busy('lead_handled')} disabled={!!pending || blocked} hint={why ?? undefined} onPress={() => void run('lead_handled', {}, 'Marked handled.')} testID="lead-handled" /> : null}
        {lead.handled_at && lead.outcome !== 'won' && lead.outcome !== 'lost' ? <RowButton label="Open again" variant="outline" busy={busy('lead_handled')} disabled={!!pending} onPress={() => void run('lead_handled', { undo: true }, 'Open again.')} /> : null}
        <RowButton label="Outcome" variant="outline" disabled={!!pending || blocked} hint={why ?? undefined} onPress={() => setPanel(panel === 'outcome' ? null : 'outcome')} testID="lead-outcome" />
        {admin ? <RowButton label="Reassign" variant="outline" disabled={!!pending} onPress={() => setPanel(panel === 'reassign' ? null : 'reassign')} testID="lead-reassign" /> : null}
        {/* 1151: back to the salesperson who brought or last had it (else the pool) */}
        {admin && (lead.claim || lead.assigned_to) ? <RowButton label="Return lead to previous owner" variant="outline" busy={busy('lead_return')} disabled={!!pending} onPress={() => void run('lead_return', {}, 'Returned to the previous owner.')} testID="lead-return" /> : null}</> : null}
      </Wrap>
      <Why why={claimFirst && (closed || !links.call) && (links.call || links.text || links.email) ? CLAIM_FIRST : callFirst && (links.text || links.email) ? CALL_FIRST : why} />
      {/* 2870: an Admin shows this lead's phone to a salesperson; Sales asks for it */}
      {all ? <LeadPhoneAccess lead={{ ...lead, assigned_to: lead.assigned_to ?? null, assigned_name: lead.assigned_name ?? null }} admin={admin} people={phonePeople} compact={compact} reload={ctx.reload} /> : null}
      {panel === 'note' ? (<View>
        <Field label="Note" value={note} onChangeText={setNote} multiline maxLength={1000} />
        <Button label="Save note" busy={busy('lead_contact')} disabled={!note.trim()} onPress={() => void run('lead_contact', { channel: 'note', note }, 'Note saved.')} />
      </View>) : null}
      {panel === 'reply' ? (<View>
        <Field label="Reply by email" value={reply} onChangeText={setReply} multiline maxLength={20000} />
        <Small>It sends from hello@carmacars.ca, never from your own email, and their answer comes back to CarmaCars. Only our own number and carmacars.ca addresses may go in it.</Small>
        <Button label="Send reply" busy={busy('lead_reply')} disabled={reply.trim().length < 2} onPress={() => void run('lead_reply', { body: reply }, 'Sent. The reply is on the lead.')} testID="lead-reply-send" />
      </View>) : null}
      {panel === 'result' && !closed ? <CallResultForm pending={busy('lead_log_call')} next={!!base} onSave={(p, next) => void saveResult(p, next)} /> : null}
      {panel === 'outcome' ? <OutcomeForm pending={busy('lead_outcome')} onSave={(p) => void run('lead_outcome', p, 'Saved.')} /> : null}
      {panel === 'reassign' ? (<View>
        <Choice label="Give the lead to" value={to} onChange={setTo} options={people.map((x) => [x.id, x.name])} />
        <Button label="Reassign" busy={busy('lead_reassign')} disabled={!to} onPress={() => void run('lead_reassign', { to }, 'Reassigned.')} />
      </View>) : null}
      <MsgLine msg={msg} />
    </View>
  );
};

/** REQ-1299: how the call went, a note and when to call back, saved in one step. */
function CallResultForm({ pending, next, onSave }: { pending: boolean; next: boolean; onSave: (p: Record<string, unknown>, next: boolean) => void }) {
  const [r, setR] = useState<CallResult | ''>('');
  const [k, setK] = useState<FollowUpKey>('none');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('10:00');
  const [note, setNote] = useState('');
  const picked = day && time ? torontoInstant(day, time) : null;
  const save = (go: boolean) => onSave({ result: r, note, follow_up: r === 'not_interested' ? null : followUpAt(k, picked) }, go);
  const off = !r || (k === 'pick' && !picked && r !== 'not_interested');
  return (
    <View testID="lead-result-form">
      <Choice label="How did the call go?" value={r} onChange={(v) => { setR(v as CallResult); setK(followUpFor(v as CallResult)); }} options={CALL_RESULTS} />
      <Field label="What they said (optional)" value={note} onChangeText={setNote} multiline maxLength={900} />
      {r !== 'not_interested' ? <Choice label="Call back" value={k} onChange={(v) => setK(v as FollowUpKey)} options={FOLLOW_UPS} /> : null}
      {r !== 'not_interested' && k === 'pick' ? <><WhenField label="Day" mode="date" value={day} onChange={setDay} /><WhenField label="Time (Toronto)" mode="time" value={time} onChange={setTime} /></> : null}
      {next ? <Button label="Save and next lead" busy={pending} disabled={off} onPress={() => save(true)} testID="lead-result-next" /> : null}
      <Button label="Save" variant={next ? 'outline' : undefined} busy={pending} disabled={off} onPress={() => save(false)} testID="lead-result-save" />
    </View>
  );
}

function OutcomeForm({ pending, onSave }: { pending: boolean; onSave: (p: Record<string, unknown>) => void }) {
  const [o, setO] = useState<Outcome>('contacted');
  const [reason, setReason] = useState('');
  const [booking, setBooking] = useState('');
  return (
    <View>
      <Choice label="Outcome" value={o} onChange={(v) => setO(v as Outcome)} options={OUTCOMES.map((x) => [x, OUTCOME_LABEL[x]])} />
      {o === 'lost' ? <Field label="Why it was lost" value={reason} onChangeText={setReason} maxLength={300} /> : null}
      {o === 'won' ? <Field label="Booking number (optional)" value={booking} onChangeText={setBooking} maxLength={40} autoCapitalize="characters" /> : null}
      <Button label="Save outcome" busy={pending} disabled={o === 'lost' && !reason.trim()} onPress={() => onSave({ outcome: o, reason, booking })} />
    </View>
  );
}

/** Next lead: a follow-up that is due first, else the oldest hot lead nobody holds. It is claimed and opens. */
export const NextLead: ClientComp<{ base: string; type?: string }> = ({ p: { base, type: kind }, ctx }) => {
  const leads = useLeads();
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const go = async () => {
    setPending(true);
    const r = await leads.lead<{ lead: string | null }>('lead_next', kind ? { type: kind } : {});
    setPending(false);
    if (!r.ok) { setMsg(r.message); return; }
    if (!r.data.lead) { setMsg('No open lead waiting: well done.'); return; }
    ctx.open(`${base}/${r.data.lead}`);
  };
  return (
    <View>
      <Button label="Next lead" size="sm" busy={pending} onPress={() => void go()} testID="lead-next" />
      {msg ? <Text accessibilityLiveRegion="polite" style={type.small}>{msg}</Text> : null}
    </View>
  );
};
