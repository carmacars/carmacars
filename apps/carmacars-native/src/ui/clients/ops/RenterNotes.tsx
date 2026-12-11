// Mirrors web/src/features/caller/RenterNotes.tsx (RenterNotes, RenterNotesLoader): what staff noted about the renter.
import { useEffect, useState } from 'react';
import { Modal, Text, View } from 'react-native';
import { Button, Field, Small } from '@/ui/kit';
import { color, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { ROLE_WORDS, noteProblem, type CallerNote, type NotesRead } from './_web';
import { dayClockTo } from './_web';
import { Bold, sentence, useOps } from './_kit';

// Renter notes (migration 0800): newest first, each with when and who. Admins and office staff add notes; nobody edits one;
// an Admin removes one with a reason (kept in the audit log). `compact` shows the last three; `formOnly` the box alone.
interface Props { renterId: string; initial: CallerNote[]; total?: number; canRemove?: boolean; callId?: string; compact?: boolean; formOnly?: boolean }

export function RenterNotesView({ renterId, initial, total, canRemove = false, callId, compact = false, formOnly = false, reload }: Props & { reload?: () => void }) {
  const { phoneDo } = useOps();
  const [notes, setNotes] = useState(initial);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [added, setAdded] = useState(0);
  const shown = compact ? notes.slice(0, 3) : notes;
  const older = Math.max(0, (total !== undefined ? total + added : notes.length) - shown.length);
  const add = async () => {
    const problem = noteProblem(body);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await phoneDo<{ ok: boolean; note: CallerNote }>('renter_note_add', { renter_id: renterId, body: body.trim(), ...(callId ? { call_id: callId } : {}) });
      setNotes((n) => [r.note, ...n]); setBody(''); setAdded((a) => a + 1); setMsg({ ok: true, text: 'Note added.' });
      if (formOnly) reload?.();
    } catch (e) { setMsg({ ok: false, text: sentence(e, 'Not saved. Try again.') }); }
    setBusy(false);
  };
  // the website's window.prompt: a reason of at least 3 characters (a small modal, so it works on both phones)
  const [removing, setRemoving] = useState<CallerNote | null>(null);
  const [reason, setReason] = useState('');
  const confirmRemove = async () => {
    const n = removing;
    if (!n || reason.trim().length < 3) return;
    setRemoving(null);
    try { await phoneDo('renter_note_remove', { id: n.id, reason: reason.trim() }); setNotes((x) => x.filter((y) => y.id !== n.id)); setMsg({ ok: true, text: 'Note removed.' }); }
    catch (e) { setMsg({ ok: false, text: sentence(e, 'Not removed. Try again.') }); }
  };
  const remove = (n: CallerNote) => { setReason(''); setRemoving(n); };
  return (
    <View testID="renter-notes" style={{ gap: space.sm }}>
      <Field label={compact ? 'Note about this call' : 'Add a note'} multiline maxLength={4000} value={body} onChangeText={setBody} placeholder="What they asked, what you told them, what happens next" testID="renter-note-body" />
      <Button label={busy ? 'Saving' : 'Add note'} busy={busy} onPress={() => void add()} testID="renter-note-add" />
      {msg ? <Text accessibilityLiveRegion="polite" style={[type.small, msg.ok ? null : { color: color.red }]}>{msg.text}</Text> : null}
      {formOnly ? null : shown.length === 0 ? <Small>No notes yet.</Small> : (
        <View accessibilityLabel="Notes, newest first" style={{ gap: space.md }}>
          {shown.map((n) => (
            <View key={n.id} testID="renter-note" style={{ gap: 2 }}>
              <Text style={type.body}>{n.body}</Text>
              <Small>{dayClockTo(n.at)} · {n.author} ({ROLE_WORDS[n.role] ?? n.role}){n.booking_number ? ` · ${n.booking_number}` : ''}{n.from_call ? ' · during a call' : ''}</Small>
              {canRemove ? <Button label="Remove" variant="ghost" onPress={() => remove(n)} testID="renter-note-remove" /> : null}
            </View>))}
        </View>)}
      <Modal visible={!!removing} transparent animationType="fade" onRequestClose={() => setRemoving(null)}>
        <View style={{ flex: 1, justifyContent: 'center', padding: space.lg, backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <View testID="renter-note-remove-dialog" style={{ backgroundColor: color.white, borderRadius: radius.md, padding: space.lg, gap: space.sm }}>
            <Text style={type.label}>Remove note</Text>
            <Field label="Why remove this note? (kept in the audit log)" value={reason} onChangeText={setReason} autoFocus testID="renter-note-remove-reason" />
            <Button label="Remove" disabled={reason.trim().length < 3} onPress={() => void confirmRemove()} testID="renter-note-remove-ok" />
            <Button label="Cancel" variant="ghost" onPress={() => setRemoving(null)} />
          </View>
        </View>
      </Modal>
      {compact && older > 0 ? <Small>{older} older on the renter&apos;s page.</Small> : null}
    </View>
  );
}

/** The notes read on demand (the Texts and calls thread of a renter): nothing is shown when the person may not read them. */
export function RenterNotesLoaderView({ renterId }: { renterId: string }) {
  const { phoneRead } = useOps();
  const [data, setData] = useState<NotesRead | null>(null);
  useEffect(() => {
    let live = true;
    phoneRead<NotesRead>('renter_notes', { renter_id: renterId }).then((d) => { if (live) setData(d); }).catch(() => { /* not theirs to read */ });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renterId]);
  if (!data) return null;
  return <View testID="thread-notes" style={{ marginTop: space.md }}><Text style={type.small}><Bold>Notes</Bold></Text><RenterNotesView renterId={renterId} initial={data.notes} canRemove={data.can_remove} compact /></View>;
}

export const RenterNotes: ClientComp<Props> = ({ p, ctx }) => <RenterNotesView {...p} reload={ctx.reload} />;
export const RenterNotesLoader: ClientComp<{ renterId: string }> = ({ p }) => <RenterNotesLoaderView renterId={p.renterId} />;
