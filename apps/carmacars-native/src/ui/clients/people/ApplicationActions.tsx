// Mirrors features/admin/ApplicationActions.tsx: the owner application's decision, checks and notes (migration 0054).
import { newestFirst } from '@/ui/clients/common/rules';
import { useState, type ReactNode } from 'react';
import { Alert, Text, View } from 'react-native';
import { Button, Field, Notice, Row, Small } from '@/ui/kit';
import { Check } from '@/ui/kit';
import { color, font, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Choice, Label, failText, useBusy, usePeopleFn } from './bits';
import { CHECKS, CHECK_RESULT } from './rules';

type R = { ok: boolean; message?: string; fieldErrors?: Record<string, string> };

export const ApplicationDecision: ClientComp<{ id: string; status: string; items: Array<{ code: string; label: string }>; owner: string; isTest: boolean; /** the terms and first invoices, and the set-up email: drawn by the page */ approve?: ReactNode; setup?: ReactNode }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [mode, setMode] = useState<'' | 'ask' | 'decline' | 'approve'>('');
  const [picked, setPicked] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const [res, setRes] = useState<R | null>(null);
  const err = (k: string) => res && !res.ok ? res.fieldErrors?.[k] ?? null : null;
  const done = (r: R) => { setRes(r); if (r.ok) { setMode(''); ctx.reload(); } };
  if (p.status === 'approved') return <View><View testID="app-approved"><Small>Approved. The owner signs the documents and pays the invoices you sent in the owner portal; their progress is on the owner record.</Small></View>{p.setup}</View>;
  if (p.status === 'declined') return <Small>Declined. Nothing else to do.</Small>;
  const approveNow = () => {
    if (p.approve) { setMode(mode === 'approve' ? '' : 'approve'); return; }
    Alert.alert(`Approve ${p.owner}? No invoice is made.`, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Approve', onPress: () => void run(async () => done(await fn('applicationApprove', { id: p.id }))) }]);
  };
  return (
    <View>
      <Small style={{ marginBottom: space.sm }}>Approve when the checks are done: you confirm each car's terms and choose its first invoices (send now, save as a draft, or record as already paid). Then {p.owner}'s account becomes active, the documents open for one signature in the owner portal, and the owner is emailed{p.isTest ? ' (a test owner: the staff emails stay with the test accounts)' : ''}.</Small>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label={busy ? 'Working' : 'Approve'} onPress={approveNow} busy={busy} testID="app-approve" />
        <Button label="Ask for something" variant="outline" onPress={() => setMode(mode === 'ask' ? '' : 'ask')} testID="app-ask-open" />
        <Button label="Decline" variant="outline" onPress={() => setMode(mode === 'decline' ? '' : 'decline')} testID="app-decline-open" />
      </Row>
      {mode === 'approve' ? p.approve : null}
      {mode === 'ask' ? (
        <View accessibilityLabel="Ask the owner for something" style={{ marginTop: space.md }}>
          <Label>What do you need?</Label>
          {p.items.map((i) => <Check key={i.code} label={i.label} on={picked.includes(i.code)} onChange={(on) => setPicked(on ? [...picked, i.code] : picked.filter((x) => x !== i.code))} testID={`app-item-${i.code}`} />)}
          {err('items') ? <Text style={[type.small, { color: color.red }]}>{err('items')}</Text> : null}
          <Field label="Message to the owner (optional)" value={message} onChangeText={setMessage} multiline testID="app-ask-message" />
          <Small style={{ marginBottom: space.sm }}>The owner gets an email and a task in their owner portal. The application waits on the owner until they answer.</Small>
          <Button label="Send to the owner" busy={busy} testID="app-ask-send" onPress={() => void run(async () => done(await fn('applicationRequest', { id: p.id, items: picked, message })))} />
        </View>) : null}
      {mode === 'decline' ? (
        <View accessibilityLabel="Decline the application" style={{ marginTop: space.md }}>
          <Field label="Reason the owner reads" value={reason} onChangeText={setReason} multiline error={err('reason')} testID="app-decline-reason" />
          <Small style={{ marginBottom: space.sm }}>The owner is emailed for each car, with this reason.</Small>
          <Button label="Decline the application" busy={busy} testID="app-decline-send" onPress={() => void run(async () => done(await fn('applicationDecline', { id: p.id, reason })))} />
        </View>) : null}
      {res && !res.ok && !res.fieldErrors ? <Notice tone="bad">{res.message ?? ''}</Notice> : null}
    </View>
  );
};

export const ApplicationChecks: ClientComp<{ id: string; checks: Record<string, { status: string; note: string | null; at: string }>; disabled: boolean }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [problem, setProblem] = useState<{ code: string; name: string; note: string } | null>(null);
  const [err, setErr] = useState('');
  const set = (code: string, status: string, note: string) => void run(async () => {
    const r = await fn('applicationCheck', { id: p.id, check: code, status, note });
    if (r.ok) { setErr(''); setProblem(null); ctx.reload(); } else setErr(failText(r));
  });
  return (
    <View testID="app-check-list">
      {CHECKS.map(([code, name]) => {
        const c = p.checks[code];
        const cur = c?.status ?? 'not_checked';
        return (
          <View key={code} style={{ marginBottom: space.md }}>
            <Text style={type.label}>{name}</Text>
            {c?.note ? <Small>{c.note}</Small> : null}
            <Choice value={cur} testID={`app-check-${code}`} onChange={(s) => { if (p.disabled || busy) return; if (s === 'problem') setProblem({ code, name, note: '' }); else set(code, s, ''); }}
              options={Object.entries(CHECK_RESULT).map(([k, l]) => ({ v: k, l }))} />
            {problem?.code === code ? (
              <View>
                <Field label={`${name}: what is the problem?`} value={problem.note} onChangeText={(note) => setProblem({ ...problem, note })} />
                <Button label="Save the problem" busy={busy} onPress={() => set(code, 'problem', problem.note)} />
              </View>) : null}
          </View>);
      })}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
};

export const ApplicationNotes: ClientComp<{ id: string; notes: Array<{ id: string; kind: string; body: string; at: string; by: string | null }> }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [body, setBody] = useState('');
  const [res, setRes] = useState<R | null>(null);
  const when = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
  const KIND: Record<string, string> = { note: 'Note', request: 'Asked the owner', reply: 'Owner answered', decision: 'Decision' };
  return (
    <View>
      {p.notes.length ? newestFirst(p.notes, 'at').map((n) => (
        <View key={n.id} style={{ marginBottom: space.sm }}><Text style={type.body}><Text style={{ fontFamily: font.semi }}>{KIND[n.kind] ?? n.kind}</Text> {n.body}</Text><Small>{when(n.at)}{n.by ? ` · ${n.by}` : ''}</Small></View>
      )) : <Small style={{ marginBottom: space.sm }}>No notes yet.</Small>}
      <Field label="Add a note (staff only)" value={body} onChangeText={setBody} multiline error={res && !res.ok ? res.fieldErrors?.body ?? null : null} testID="app-note" />
      <Button label="Add note" variant="outline" busy={busy} testID="app-note-add" onPress={() => void run(async () => { const r = await fn('applicationNote', { id: p.id, body }); setRes(r); if (r.ok) { setBody(''); ctx.reload(); } })} />
      {res && !res.ok && !res.fieldErrors ? <Notice tone="bad">{res.message ?? ''}</Notice> : null}
    </View>
  );
};
