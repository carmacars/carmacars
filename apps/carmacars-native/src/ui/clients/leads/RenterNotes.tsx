import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { color, space, TOUCH, type } from '@/theme';
import { Appear, Button, Field } from '@/ui/kit';
import type { ClientComp } from '../types';
import { dayClock, noteProblem, ROLE_WORDS, type CallerNote } from './model';
import { Ask, useLeads, type Msg } from './parts';

// web/src/features/caller/RenterNotes.tsx. Renter notes (0800): what staff noted about the renter, newest first, each with
// when and who. Admins and office staff add notes; nobody edits one; an Admin removes one with a reason (kept in the
// audit log). compact: the last three and the box. formOnly: the box alone; the page reloads after a note.
type Props = { renterId: string; initial: CallerNote[]; total?: number; canRemove?: boolean; callId?: string; compact?: boolean; formOnly?: boolean };
export const RenterNotes: ClientComp<Props> = ({ p: { renterId, initial, total, canRemove = false, callId, compact = false, formOnly = false }, ctx }) => {
  const { phone } = useLeads();
  const [notes, setNotes] = useState(initial);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [added, setAdded] = useState(0);
  const [removing, setRemoving] = useState<CallerNote | null>(null);
  const shown = compact ? notes.slice(0, 3) : notes;
  const older = Math.max(0, (total !== undefined ? total + added : notes.length) - shown.length);

  const add = async () => {
    const problem = noteProblem(body);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    setBusy(true); setMsg(null);
    const r = await phone<{ ok?: boolean; note: CallerNote }>('renter_note_add', { renter_id: renterId, body: body.trim(), ...(callId ? { call_id: callId } : {}) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message || 'Not saved. Try again.' }); return; }
    setNotes((n) => [r.data.note, ...n]); setBody(''); setAdded((a) => a + 1); setMsg({ ok: true, text: 'Note added.' });
    if (formOnly) ctx.reload();
  };
  const remove = async (n: CallerNote, reason: string) => {
    setRemoving(null);
    if (!reason || reason.trim().length < 3) return;
    const r = await phone('renter_note_remove', { id: n.id, reason: reason.trim() });
    if (!r.ok) { setMsg({ ok: false, text: r.message || 'Not removed. Try again.' }); return; }
    setNotes((x) => x.filter((y) => y.id !== n.id)); setMsg({ ok: true, text: 'Note removed.' });
  };

  return (
    <View testID="renter-notes">
      <Field label={compact ? 'Note about this call' : 'Add a note'} value={body} onChangeText={setBody} multiline maxLength={4000} style={compact ? { minHeight: 64 } : undefined}
        placeholder="What they asked, what you told them, what happens next" testID="renter-note-body" error={msg && !msg.ok ? msg.text : null} />
      <Button label={busy ? 'Saving' : 'Add note'} busy={busy} onPress={() => void add()} testID="renter-note-add" />
      {msg?.ok ? <Appear><Text accessibilityLiveRegion="polite" style={[type.small, { color: color.ok }]}>{msg.text}</Text></Appear> : null}
      {formOnly ? null : shown.length === 0 ? <Text style={type.small}>No notes yet.</Text> : (
        <View accessibilityLabel="Notes, newest first">{newestFirst(shown, 'at').map((n) => (
          <Appear key={n.id}><View testID="renter-note" style={{ borderTopWidth: 1, borderColor: color.line, paddingVertical: space.sm }}>
            <Text style={[type.body, { color: color.ink }]}>{n.body}</Text>
            <Text style={type.small}>{dayClock(n.at)} · {n.author} ({ROLE_WORDS[n.role] ?? n.role}){n.booking_number ? ` · ${n.booking_number}` : ''}{n.from_call ? ' · during a call' : ''}</Text>
            {canRemove ? <Pressable accessibilityRole="button" accessibilityLabel="Remove this note" onPress={() => setRemoving(n)} style={{ minHeight: TOUCH, justifyContent: 'center', alignSelf: 'flex-start' }} testID="renter-note-remove">
              <Text style={[type.small, { color: color.red, textDecorationLine: 'underline' }]}>Remove</Text>
            </Pressable> : null}
          </View></Appear>))}</View>)}
      {compact && older > 0 ? <Text style={type.small}>{older} older on the renter&apos;s page.</Text> : null}
      <Ask open={!!removing} question="Why remove this note? (kept in the audit log)" onAnswer={(v) => { if (removing) void remove(removing, v); }} onCancel={() => setRemoving(null)} />
    </View>
  );
};
