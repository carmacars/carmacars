import { useState } from 'react';
import { View } from 'react-native';
import { useAct, useApp } from '@/app-state';
import { when } from '@/logic/format';
import { space } from '@/theme';
import { Appear, Button, Field, Notice, P, Small } from '@/ui/kit';
import { forgetTrip } from './load';

// The booking page's small forms (REQ-844), each calling the server action the site's form calls: withdraw a request,
// answer a question from our team, and add a note to a request.
export function Withdraw({ number, onDone }: { number: string; onDone: () => void }) {
  const { api } = useApp();
  const [sure, setSure] = useState(false);
  const a = useAct();
  if (!sure) return <Button label="Withdraw request" variant="outline" onPress={() => setSure(true)} testID="withdraw" />;
  return (
    <Notice>
      <P>Withdraw this request? No money has moved, so nothing is refunded or charged.</P>
      {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
      <Button label={a.busy ? 'Withdrawing' : 'Yes, withdraw'} busy={!!a.busy} onPress={() => void a.act('w', () => api.call('renter.withdraw', { params: { number } })).then((r) => { if (r.ok) { forgetTrip(); onDone(); } })} />
      <Button label="Keep it" variant="ghost" onPress={() => setSure(false)} />
    </Notice>
  );
}

export function InfoReply({ number, id, onDone }: { number: string; id: string; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  if (sent) return <Appear><Notice tone="ok">Thank you. Your answer is with our team.</Notice></Appear>;
  return (
    <View>
      <Field label="Your answer" multiline maxLength={2000} value={text} onChangeText={setText} error={a.fieldErrors.body ?? a.fieldErrors.reply ?? a.error} />
      <Button label={a.busy ? 'Sending' : 'Send answer'} busy={!!a.busy}
        onPress={() => void a.act('reply', () => api.call('renter.infoReply', { params: { number, id }, body: { body: text } })).then((r) => { if (r.ok) { setSent(true); forgetTrip(); onDone(); } })} />
    </View>
  );
}

export function RequestNotes({ number, notes: first }: { number: string; notes: Array<{ id: string; at: string; body: string }> }) {
  const { api } = useApp();
  const a = useAct();
  const [notes, setNotes] = useState(first);
  const [text, setText] = useState('');
  const [added, setAdded] = useState(false);
  const why = !text.trim() ? 'Write your note first' : undefined;
  return (
    <View testID="request-notes-card">
      {notes.map((n) => <View key={n.id} style={{ marginBottom: space.sm }}><Small>{when(n.at)}</Small><P>{n.body}</P></View>)}
      <Field label="Add a note to your request" multiline maxLength={1000} value={text} onChangeText={(t) => { setText(t); setAdded(false); }} testID="request-note-input"
        help="A flight number, a question or a change of plan. Our team sees it on your request right away." error={a.error} />
      {added ? <Small>Added. Our team has it.</Small> : null}
      <Button label={a.busy ? 'Adding' : 'Add the note'} busy={!!a.busy} disabled={!!why} hint={why} testID="request-note-add"
        onPress={() => void a.act('note', () => api.call('renter.requestNote', { params: { number }, body: { body: text } })).then((r) => {
          if (r.ok) { setNotes(r.data); setText(''); setAdded(true); }
        })} />
      {why ? <Small>{why}</Small> : null}
    </View>
  );
}
