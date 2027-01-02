import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Alert, Share, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Appear, Button, Card, Field } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { NOT_KEPT, queueFor, useArrivals } from '@/photo-queue';
import { Sending } from '@/ui/sending';
import { when } from '@/logic/format';
import type { ClientComp } from '../types';
import { AddressLookup } from '../owners/AddressInput';
import { B, Fold, Head, Hint, PhotoField, Said, Select, Sheet, Small, Toggle, openOut, useCall, useRun, wire, type Msg, type Picked } from './parts';
import { SENDERS, emailProblem, pickSender, recipientChoices, senderChoices, sentWords, type Conversation, type Recipient, type Sender } from './rules';
import { Msg as MsgRules } from '@/shared';

// The native counterparts of the booking page's renter and message parts: RenterEdit (web: features/money/RenterEdit.tsx),
// RenterMerge and RenterMerges (features/money/RenterMerge.tsx), EmailRenter (features/messages), NoteRemove and
// CallExtras (features/activity), CheckTools (features/deposit-review), EvidenceUpload (features/fee-evidence) and
// StaffDocUpload (features/admin).

// ---------------------------------------------------------------- RenterEdit
type K = 'full_name' | 'email' | 'mobile' | 'date_of_birth' | 'address_line1' | 'address_line2' | 'city' | 'province' | 'postal_code' | 'licence_number' | 'licence_class' | 'licence_issuer' | 'licence_expiry' | 'staff_note';
interface RenterForm { renter_id: string; may_edit: boolean; now: Record<K, string | null>; edits: Array<{ at: string; by: string | null; reason: string | null; fields: string[]; before: Record<string, unknown>; after: Record<string, unknown> }> }
const LABEL: Record<K, string> = { full_name: 'Full legal name', email: 'Email', mobile: 'Phone', date_of_birth: 'Date of birth', address_line1: 'Home address', address_line2: 'Unit or line 2',
  city: 'City', province: 'Province', postal_code: 'Postal code', licence_number: 'Licence number', licence_class: 'Licence class', licence_issuer: 'Licence issued by', licence_expiry: 'Licence expiry', staff_note: 'Staff note' };

export const RenterEdit: ClientComp<{ x: RenterForm; startOpen?: boolean }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const x = p.x;
  const [open, setOpen] = useState(!!p.startOpen);
  const init = Object.fromEntries((Object.keys(LABEL) as K[]).map((k) => [k, x.now[k] ?? ''])) as Record<K, string>;
  const [f, setF] = useState<Record<K, string>>(init);
  const [reason, setReason] = useState('');
  const [sendLink, setSendLink] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  if (!x.may_edit && !x.edits.length) return null;
  const save = () => run(async () => {
    setMsg(null);
    const changed = (Object.keys(LABEL) as K[]).filter((k) => (f[k] ?? '').trim() !== (init[k] ?? '').trim());
    if (!changed.length) { setMsg({ ok: false, text: 'Nothing changed yet.' }); return; }
    const body: Record<string, unknown> = { renter: x.renter_id, reason: reason.trim() || undefined, send_link: sendLink };
    for (const k of changed) body[k] = f[k].trim();
    const r = await fn<{ warnings?: Array<{ name: string }>; email_changed?: boolean; email?: string; signin?: string; link_sent?: boolean }>('booking.editRenter', body);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    const d = r.data;
    const w = d.warnings?.length ? ` Note: ${d.warnings.map((y) => y.name).join(', ')} has the same phone.` : '';
    setMsg({ ok: true, text: `Saved.${d.email_changed ? ` The email is now ${d.email}${d.signin === 'updated' ? ', on the sign-in too' : ''}.${d.link_sent ? ' The renter has a link to set a password.' : ''}${d.signin?.startsWith('not') ? ` The sign-in was ${d.signin}.` : ''}` : ''}${w}` });
    setOpen(false); ctx.reload();
  });
  const input = (k: K, kind?: 'email' | 'tel' | 'date') => kind === 'date'
    ? <WhenField key={k} label={LABEL[k]} mode="date" value={f[k]} onChange={(v) => setF((s) => ({ ...s, [k]: v }))} testID={`re-${k}`} />
    : <Field key={k} label={LABEL[k]} value={f[k]} onChangeText={(v) => setF((s) => ({ ...s, [k]: v }))} testID={`re-${k}`} keyboardType={kind === 'email' ? 'email-address' : kind === 'tel' ? 'phone-pad' : 'default'} autoCapitalize={kind === 'email' ? 'none' : 'words'} />;
  return (
    <Card testID="renter-edit">
      <Head title="Renter details" aside={x.may_edit && !open ? <Button label="Edit renter" variant="outline" onPress={() => setOpen(true)} testID="re-open" /> : undefined} />
      {!open ? <Small>{x.now.full_name} · {x.now.email ?? 'no email'} · {x.now.mobile ?? 'no phone'}{x.now.staff_note ? ` · Note: ${x.now.staff_note}` : ''}</Small> : (
        <Appear>
          {input('full_name')}{input('email', 'email')}{input('mobile', 'tel')}{input('date_of_birth', 'date')}
          {input('licence_number')}{input('licence_expiry', 'date')}{input('licence_class')}{input('licence_issuer')}
          <AddressLookup idp="re-home" label="Find the home address" onParts={(pp) => setF((s) => ({ ...s, ...(pp.street ? { address_line1: pp.street } : {}), ...(pp.unit ? { address_line2: `Unit ${pp.unit}` } : {}), ...(pp.city ? { city: pp.city } : {}), ...(pp.postal_code ? { postal_code: pp.postal_code } : {}) }))} />
          {input('address_line1')}{input('address_line2')}{input('city')}{input('province')}{input('postal_code')}
          <Field label="Staff note (staff only)" multiline value={f.staff_note} onChangeText={(v) => setF((s) => ({ ...s, staff_note: v }))} testID="re-staff_note" />
          <Field label="Why (optional)" value={reason} onChangeText={setReason} testID="re-reason" />
          {f.email.trim() !== (init.email ?? '') ? <Toggle label="Email the renter a link to set a password at the new address" on={sendLink} onChange={setSendLink} testID="re-link" /> : null}
          <Button label={pending ? 'Saving' : 'Save the renter'} busy={pending} onPress={save} testID="re-save" />
          <Button label="Cancel" variant="ghost" onPress={() => { setOpen(false); setF(init); }} />
        </Appear>)}
      <Said m={msg} />
      {x.edits.length > 0 ? <Fold summary={`Corrections (${x.edits.length})`} testID="re-edits">
        {newestFirst(x.edits, 'at').map((e, i) => <Small key={i}>{when(e.at)}{e.by ? `, ${e.by}` : ''}: {e.fields.map((k) => `${LABEL[k as K] ?? k} ${String(e.before[k] ?? 'none')} to ${String(e.after[k] ?? 'none')}`).join('; ')}{e.reason ? ` (${e.reason})` : ''}</Small>)}
      </Fold> : null}
    </Card>
  );
};

// ---------------------------------------------------------------- RenterMerge, RenterMerges
type DuplicateRow = { id: string; legal_name: string; email: string | null; mobile: string | null; date_of_birth: string | null; bookings: number; why: string };
export const RenterMerge: ClientComp<{ renterId: string; name: string; rows: DuplicateRow[] }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [msg, setMsg] = useState<Msg>(null);
  if (!p.rows.length) return null;
  const merge = (r: DuplicateRow) => Alert.alert('Merge into this record', `Merge ${r.legal_name} (${r.bookings} booking${r.bookings === 1 ? '' : 's'}) into ${p.name}? This cannot be undone from here.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Merge', style: 'destructive', onPress: () => run(async () => { const x = await fn<{ account_moved: boolean }>('booking.renterMerge', { keep: p.renterId, merge: r.id }); setMsg(x.ok ? { ok: true, text: `Merged.${x.data.account_moved ? ' Their sign-in moved here too.' : ''}` } : { ok: false, text: x.message }); if (x.ok) ctx.reload(); }) }]);
  return (
    <Card testID="renter-merge">
      <Head title={`Possible duplicates of ${p.name} (${p.rows.length})`} />
      <Hint>The same person entered twice? Merge the other record into this one: its bookings, licences, cards, payments, documents and messages move here, and any detail missing here is filled from it.</Hint>
      {p.rows.map((r) => (
        <View key={r.id} testID="renter-duplicate" style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: color.line }}>
          <Text style={type.body}><B>{r.legal_name}</B> <Text style={type.small}>{[r.email, r.mobile, r.date_of_birth].filter(Boolean).join(' · ')} · {r.bookings} booking{r.bookings === 1 ? '' : 's'}</Text></Text>
          <Small>{r.why}</Small>
          <Button label="Merge into this record" variant="outline" disabled={pending} onPress={() => merge(r)} testID="renter-merge-go" style={{ marginTop: space.sm }} />
        </View>))}
      <Said m={msg} />
    </Card>
  );
};

type MergeRow = { id: string; keep_id: string; merged_id: string; auto: boolean; reason: string | null; keep_name: string | null; merged_name: string | null; by: string | null; aliases: string[]; moved: number; at: string; undone_at: string | null };
export const RenterMerges: ClientComp<{ rows: MergeRow[]; admin: boolean; base?: string }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [msg, setMsg] = useState<Msg>(null);
  const [undo, setUndo] = useState<MergeRow | null>(null);
  const [why, setWhy] = useState('');
  if (!p.rows.length) return null;
  const base = p.base ?? '/admin/renters';
  const w = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  return (
    <Card testID="renter-merges">
      <Head title={`Merged records (${p.rows.length})`} />
      {newestFirst(p.rows, 'at').map((r) => (
        <View key={r.id} testID="renter-merge-row" style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: color.line }}>
          <Small><B>{r.merged_name ?? 'A record'}</B> into <Text style={{ textDecorationLine: 'underline', color: color.ink }} accessibilityRole="link" onPress={() => ctx.open(`${base}/${r.keep_id}`)}>{r.keep_name ?? 'this record'}</Text>, {w(r.at)}, {r.auto ? 'automatically (the same person)' : `by ${r.by ?? 'staff'}`}. {r.moved} item{r.moved === 1 ? '' : 's'} moved.
            {r.aliases.length > 0 ? ` Also signs in with ${r.aliases.join(', ')}.` : ''}{r.undone_at ? <B>{` Undone ${w(r.undone_at)}.`}</B> : null}</Small>
          {p.admin && !r.undone_at ? <Button label="Undo" variant="outline" disabled={pending} onPress={() => { setWhy(''); setUndo(r); }} testID="renter-merge-undo" style={{ marginTop: space.sm }} /> : null}
        </View>))}
      <Said m={msg} />
      <Sheet open={!!undo} onClose={() => setUndo(null)} title="Undo this merge?">
        <Small style={{ marginBottom: space.md }}>Everything moved goes back to the other record. Why?</Small>
        <Field label="Why" value={why} onChangeText={setWhy} />
        <Button label="Undo" busy={pending} onPress={() => { const r = undo!; setUndo(null); run(async () => { const x = await fn('booking.leadAct', { action: 'renter_merge_undo', p: { merge: r.id, reason: why } }); setMsg(x.ok ? { ok: true, text: 'Undone: the two records are separate again.' } : { ok: false, text: x.message }); if (x.ok) ctx.reload(); }); }} />
        <Button label="Cancel" variant="ghost" onPress={() => setUndo(null)} />
      </Sheet>
    </Card>
  );
};

// ---------------------------------------------------------------- EmailRenter
export const EmailRenter: ClientComp<{ c: Conversation; initialTo?: Recipient }> = ({ p, ctx }) => {
  const { act } = useCall();
  const c = p.c;
  const tos = recipientChoices(c);
  const initialTo = p.initialTo ?? 'renter';
  const [to, setTo] = useState<Recipient>(tos.some(([k]) => k === initialTo) ? initialTo : (tos[0]?.[0] ?? 'renter'));
  const [sender, setSender] = useState<Sender>(pickSender(c, to));
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [anyway, setAnyway] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  if (!tos.length) return <Hint>This booking has no renter to write to.</Hint>;
  const senders = senderChoices(c, to);
  const from = pickSender(c, to, sender);
  const address = to === 'adjuster' ? c.adjuster?.email : c.renter?.email;
  const problem = emailProblem(subject, body);
  const held = to === 'renter' && !!c.do_not_email;
  const send = () => { if (problem) { setMsg({ ok: false, text: problem }); return; } run(async () => {
    const r = await act('ops', 'booking_email', { booking: c.booking_id, to, sender: from, subject: subject.trim(), body, email_anyway: held && anyway });
    setMsg(r.ok ? { ok: true, text: sentWords(to, (r.data as { emailed?: boolean } | undefined)?.emailed !== false) } : { ok: false, text: r.message });
    if (r.ok) { setSubject(''); setBody(''); setAnyway(false); ctx.reload(); }
  }); };
  return (
    <View testID="email-renter">
      {tos.length > 1 ? <Select label="To" value={to} options={tos} onChange={(v) => { setTo(v); setSender(pickSender(c, v, sender)); }} testID="email-to" /> : null}
      {senders.length > 1 ? <Select label="From" value={from} options={senders} onChange={setSender} testID="email-from" /> : <Field label="From" value={SENDERS[from].label} editable={false} testID="email-from" />}
      <Hint>{SENDERS[from].address}{address ? `, to ${address}` : ''}. Replies come back to {from === 'blindspot' ? 'blindspotcarrental@carmacars.ca' : 'bookings@carmacars.ca'}.</Hint>
      {to === 'renter' && c.quick_replies.length > 0 ? <Select label="Quick reply" value="" testID="email-quick-reply"
        options={[['', 'Choose a reply'], ...c.quick_replies.map((q) => [q.id, q.title] as [string, string])]}
        onChange={(id) => { const q = c.quick_replies.find((x) => x.id === id); if (q) { setBody(q.body); if (!subject.trim()) setSubject(q.title); } }} /> : null}
      <Field label="Subject" maxLength={150} value={subject} onChangeText={setSubject} placeholder={`Your booking ${c.booking}`} />
      <Field label="Message" multiline maxLength={4000} value={body} onChangeText={setBody} style={{ minHeight: 140 }} />
      {held ? <Toggle label={MsgRules.EMAIL_ANYWAY_WORDS} hint={MsgRules.EMAIL_HELD_WORDS} on={anyway} onChange={setAnyway} testID="email-anyway" /> : null}
      <Said m={msg} />
      <Button label={pending ? 'Sending' : to === 'adjuster' ? 'Email the adjuster' : 'Email the renter'} busy={pending} disabled={!!problem} hint={problem ?? undefined} onPress={send} testID="email-send" />
    </View>
  );
};

// ---------------------------------------------------------------- NoteRemove
export const NoteRemove: ClientComp<{ id: string }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [msg, setMsg] = useState<Msg>(null);
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState('');
  const [pending, run] = useRun();
  const remove = () => {
    if (why.trim().length < 3) return;
    setOpen(false);
    run(async () => {
      // the phone route answers { ok: true } or { error } (web: features/phone/client.tsx phoneDo)
      const r = (await fn('booking.phoneDo', { action: 'renter_note_remove', id: p.id, reason: why.trim() })) as { ok?: boolean; message?: string; error?: string };
      const err = r.ok ? null : (r.error ?? r.message ?? 'Not removed. Try again.');
      setMsg(err ? { ok: false, text: err } : { ok: true, text: 'Note removed.' });
      if (!err) ctx.reload();
    });
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
      <Button label="Remove" variant="outline" busy={pending} onPress={() => { setWhy(''); setOpen(true); }} testID="renter-note-remove" />
      {msg ? <Small style={msg.ok ? undefined : { color: color.red }}>{msg.text}</Small> : null}
      <Sheet open={open} onClose={() => setOpen(false)} title="Remove this note">
        <Field label="Why remove this note? (kept in the audit log)" value={why} onChangeText={setWhy} />
        <Button label="Remove" variant="danger" disabled={why.trim().length < 3} onPress={remove} />
        <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
      </Sheet>
    </View>
  );
};

// ---------------------------------------------------------------- CallExtras
type Extra = { recordings?: Array<{ url: string; source?: string }>; summary_lines?: string[]; transcript?: Array<{ who: string; text: string }>; voicemail_url?: string | null };
export const CallExtras: ClientComp<{ x: Extra }> = ({ p, ctx }) => {
  const [open, setOpen] = useState(false);
  const x = p.x;
  const recs = (x.recordings ?? []).filter((r) => r && typeof r.url === 'string' && (r.url.startsWith('/api/staff/phone/recording?') || /^https:\/\//.test(r.url)));
  const lines = (x.summary_lines ?? []).filter(Boolean);
  const transcript = (x.transcript ?? []).filter((d) => d && d.text);
  if (!recs.length && lines.length < 2 && !transcript.length && !x.voicemail_url) return null;
  return (
    <View testID="activity-call-extras">
      {lines.length > 1 ? <Small testID="activity-call-summary"><B>Summary:</B> {lines.join(' ')}</Small> : null}
      {recs.map((r, i) => <Button key={i} label={r.source === 'site' ? 'Play the call recording' : `Play the recording${recs.length > 1 ? ` ${i + 1}` : ''}`} variant="outline"
        onPress={() => (r.url.startsWith('/') ? ctx.open(r.url) : openOut(r.url))} testID={r.source === 'site' ? 'activity-call-recording' : 'activity-call-recording-link'} />)}
      {x.voicemail_url && /^https:\/\//.test(x.voicemail_url) ? <Button label="Play the voicemail" variant="outline" onPress={() => openOut(x.voicemail_url!)} /> : null}
      {transcript.length > 0 ? <>
        <Button label={open ? 'Hide the transcript' : 'Show the transcript'} variant="ghost" onPress={() => setOpen(!open)} testID="activity-call-transcript-toggle" />
        {open ? <Appear><View testID="activity-call-transcript">{transcript.map((d, i) => <Small key={i}>{d.who === 'call' ? null : <B>{d.who === 'us' ? 'CarmaCars: ' : 'Caller: '}</B>}{d.text}</Small>)}</View></Appear> : null}
      </> : null}
    </View>
  );
};

// ---------------------------------------------------------------- CheckTools
export const CheckTools: ClientComp<{ rin: string | null | undefined; tollUrl: string; places: Array<{ key: string; name: string; url: string }>; readHref: string; settingsHref: string | null }> = ({ p, ctx }) => {
  const [copied, setCopied] = useState(false);
  return (
    <View testID="check-tools">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
        <Small>Our RIN:</Small>
        {p.rin ? <>
          <Text testID="check-rin" style={[type.body, { fontFamily: font.mono, color: color.ink }]} selectable>{p.rin}</Text>
          <Button label={copied ? 'Copied' : 'Copy RIN'} variant="outline" onPress={() => { void Share.share({ message: p.rin! }).then(() => setCopied(true)).catch(() => setCopied(false)); }} testID="check-rin-copy" />
        </> : <Small testID="check-rin-missing">Not set yet.{p.settingsHref ? <> Add it in <Text style={{ textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => ctx.open(p.settingsHref!)}>Program settings</Text> (company RIN).</> : ' Ask an Admin to add it in Program settings.'}</Small>}
      </View>
      <Button label="Open the 407 ETR account" onPress={() => openOut(p.tollUrl)} testID="check-407" />
      <Button label="Upload a statement or screenshot" variant="outline" onPress={() => ctx.open(p.readHref)} testID="check-upload" />
      <Hint>In the 407 account, download the statement (PDF or CSV) and upload it here. For a ticket, take a screenshot of what the city shows and upload it.</Hint>
      {p.places.length > 0 ? <View testID="check-places" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {p.places.map((x) => <Button key={x.key} label={x.name} variant="outline" onPress={() => openOut(x.url)} testID={`check-place-${x.key}`} />)}
      </View> : null}
    </View>
  );
};

// ---------------------------------------------------------------- EvidenceUpload
const EV_KINDS: Array<[string, string]> = [['receipt', 'Receipt'], ['invoice', 'Invoice'], ['photo', 'Photo'], ['notice', 'Notice (ticket, 407)'], ['police_report', 'Police report'], ['damage_closeup', 'Damage close-up'], ['other', 'Other']];
export const EvidenceUpload: ClientComp<{ bookingId: string; lineId: string; testId?: string }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('receipt');
  const [file, setFile] = useState<Picked | null>(null);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const added = (d: unknown) => { setMsg({ ok: true, text: (d as { evidence_status?: string } | null)?.evidence_status === 'ok' ? 'Attached: the evidence is complete.' : 'Attached. Something is still missing (see the line).' }); ctx.reload(); };
  // REQ-1370: the file is kept on the phone at once and sent in the background
  const group = `fee-evidence:${p.lineId}`;
  useArrivals(group, (x) => added(x.data));
  const send = () => run(async () => {
    setMsg(null);
    const values = { booking: p.bookingId, line: p.lineId, kind, note };
    if (file) {
      if (!(await queueFor(group, 'evidence', file, { via: 'portal', action: 'booking.feeEvidenceUpload', p: JSON.stringify(values), name: file.name }))) { setMsg({ ok: false, text: NOT_KEPT }); return; }
    } else {
      const r = await fn<{ evidence_status: string }>('booking.feeEvidenceUpload', { ...values, file: null });
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      added(r.data);
    }
    setFile(null); setNote(''); setOpen(false);
  });
  if (!open) return <View><Sending group={group} /><Button label="Attach evidence" variant="outline" onPress={() => setOpen(true)} testID={p.testId} />{msg ? <Small style={msg.ok ? undefined : { color: color.red }}>{msg.text}</Small> : null}</View>;
  return (
    <Appear><View testID={p.testId ? `${p.testId}-form` : undefined}>
      <Select label="What it is" value={kind} options={EV_KINDS} onChange={setKind} />
      <PhotoField label="The file (photo or PDF, under 15 MB)" file={file} onFile={(f, why) => { setFile(f); if (why) setMsg({ ok: false, text: why }); }} />
      <Field label="A note or description (the renter may see it)" multiline value={note} onChangeText={setNote} placeholder="What it shows: where, when, how bad" />
      <Button label={pending ? 'Sending' : 'Attach'} busy={pending} onPress={send} />
      <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
      <Said m={msg} />
    </View></Appear>
  );
};

// ---------------------------------------------------------------- StaffDocUpload
type Kind = 'licence_front' | 'licence_back' | 'coverage_proof' | 'insurer_document' | 'other';
const DOC_KINDS: Array<[Kind, string]> = [['coverage_proof', 'Insurance policy or pink card'], ['licence_front', 'Licence, front'], ['licence_back', 'Licence, back'], ['insurer_document', 'Insurer letter (authorization, claim)'], ['other', 'Other document']];
const EMPTY = { insurer_name: '', policy_number: '', policy_expiry: '', title: '', page_kind: '' };
export const StaffDocUpload: ClientComp<{ bookingId: string; drivers: Array<{ driver_id: string; full_name: string }> }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('coverage_proof');
  const [driver, setDriver] = useState(p.drivers[0]?.driver_id ?? '');
  const [file, setFile] = useState<Picked | null>(null);
  const [f, setF] = useState(EMPTY);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const licence = kind === 'licence_front' || kind === 'licence_back';
  const upload = () => run(async () => {
    setMsg(null);
    if (!file) { setMsg({ ok: false, text: 'Choose the file first.' }); return; }
    let r;
    if (licence) {
      if (!driver) { setMsg({ ok: false, text: 'Choose the driver.' }); return; }
      r = await fn<{ check?: string | null }>('booking.staffLicenceUpload', { booking: p.bookingId, kind, driver, file: wire(file) });
    } else {
      const details: Record<string, string> = {};
      for (const [k, v] of Object.entries(f)) if (v.trim()) details[k] = v.trim();
      // the file goes straight to private storage by a signed link; the action registers what arrived
      const t = await fn<{ url: string; headers: Record<string, string>; ticket: string }>('booking.staffDocumentUploadStart', { booking: p.bookingId, kind, type: file.type, size: file.size });
      if (!t.ok) { setMsg({ ok: false, text: t.message }); return; }
      const put = await fetch(t.data.url, { method: 'PUT', body: await (await fetch(file.uri)).blob(), headers: t.data.headers }).catch(() => null);
      if (!put?.ok) { setMsg({ ok: false, text: 'The upload did not finish. Check the connection and try again.' }); return; }
      r = await fn('booking.staffDocumentUploadFinish', { ticket: t.data.ticket, details });
    }
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: 'Uploaded. It is on the booking; review it with Review documents.' });
    // REQ-886: the licence read runs after the upload, never waited on; a photo it cannot use is asked for again then
    const check = (r.data as { check?: string | null } | null)?.check;
    if (check) void fn<{ retake: string | null }>('booking.staffLicenceCheck', { check }).then((c) => { if (c.ok && c.data?.retake) setMsg({ ok: false, text: c.data.retake }); }).catch(() => undefined);
    setFile(null); setF(EMPTY); ctx.reload();
  });
  if (!open) return <Button label="Upload a document" variant="outline" onPress={() => setOpen(true)} testID="sdu-open" />;
  return (
    <Appear><View testID="staff-doc-upload">
      <Select label="Document" value={kind} options={DOC_KINDS} onChange={setKind} testID="sdu-kind" />
      {licence ? <Select label="Driver" value={driver} options={p.drivers.map((d) => [d.driver_id, d.full_name] as [string, string])} onChange={setDriver} testID="sdu-driver" /> : null}
      {kind === 'coverage_proof' ? <>
        <Select label="Which page" value={f.page_kind} onChange={(v) => setF((s) => ({ ...s, page_kind: v }))} testID="sdu-page"
          options={[['', 'The whole policy'], ['pink_slip', 'Pink slip'], ['endorsement', 'OPCF 27 endorsement page'], ['card_benefit', 'Card benefit document']]} />
        <Field label="Insurer (optional)" value={f.insurer_name} onChangeText={(v) => setF((s) => ({ ...s, insurer_name: v }))} testID="sdu-ins" />
        <Field label="Policy number (optional)" value={f.policy_number} onChangeText={(v) => setF((s) => ({ ...s, policy_number: v }))} />
        <WhenField label="Policy expiry (optional)" mode="date" value={f.policy_expiry} onChange={(v) => setF((s) => ({ ...s, policy_expiry: v }))} />
      </> : null}
      {kind === 'insurer_document' || kind === 'other' ? <Field label="Name (optional)" value={f.title} onChangeText={(v) => setF((s) => ({ ...s, title: v }))} /> : null}
      <PhotoField label="File (photo or PDF, up to 15 MB)" file={file} onFile={(x, why) => { setFile(x); if (why) setMsg({ ok: false, text: why }); }} testID="sdu-file" />
      <Button label={pending ? 'Uploading…' : 'Upload'} busy={pending} onPress={upload} testID="sdu-save" />
      <Button label="Close" variant="ghost" onPress={() => { setOpen(false); setMsg(null); }} />
      {msg ? <Small testID="sdu-msg" style={msg.ok ? undefined : { color: color.red }}>{msg.text}</Small> : null}
    </View></Appear>
  );
};
