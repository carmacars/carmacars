// Mirrors web/src/features/live/ChatInbox.tsx (ChatInbox): Live chat for staff, every conversation with the visitor beside it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Appear, Badge, Busy, Button, Card, Check, Chip, Field, H3, Notice, Row, Small, Wrap } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { agoWords, aiPausedText, clock, closedWords, EVENT_WORDS, newWaitingMessages, seenFrom, STATUS_WORDS, type ChatMsg, type ChatRow, type Inbox, type Thread } from './_web';
import { Bold, Lnk, Tag, useOps, usePoll, sentence } from './_kit';

// Admin > Bookings > Live chat and the assistants' Live chat (migration 0060): take over (the assistant stops), reply, hand
// back, close; typing and unread counts; a waiting chat shows its minutes against the first reply target. The list
// refreshes every 5 seconds and the open chat every 2 to 3. Since 0370: the count is the chats that need a reply, "AI
// replies paused: <reason>" when the assistant does not answer, and follow-ups (the visitor left with a phone or email).
// A local notice shows even while the app is in front.
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
export const ChatInbox: ClientComp<{ initial: Inbox; portal: 'admin' | 'va'; openId?: string }> = ({ p, ctx }) => {
  const { liveRead, liveDo } = useOps();
  const [inbox, setInbox] = useState(p.initial);
  const [sel, setSel] = useState<string | null>(p.openId ?? p.initial.open.find((c) => c.needs_reply ?? c.status === 'waiting')?.id ?? p.initial.open[0]?.id ?? null);
  const [showClosed, setShowClosed] = useState(false);
  const [err, setErr] = useState('');
  const seen = useRef(seenFrom(p.initial.open));
  const refresh = useCallback(async () => {
    try {
      const n = await liveRead<Inbox>('chat_inbox');
      setInbox(n); setErr('');
      // a new visitor message waiting for staff: the phone's own notice when "Desktop alerts" is on (the website's Notification)
      for (const c of newWaitingMessages(n.open, seen.current)) {
        if (!n.prefs.desktop_alerts) continue;
        void Notifications.getPermissionsAsync().then((g) => {
          if (!g.granted) return;
          return Notifications.scheduleNotificationAsync({ identifier: `${c.id}:${c.last_visitor_id ?? 0}`, content: { title: `Live chat ${c.number}: ${c.who}`, body: c.last ?? c.human_reason ?? 'asked for a person' }, trigger: null });
        }).catch(() => undefined);
      }
    } catch (e) { setErr(sentence(e, 'Could not refresh')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  usePoll(() => void refresh(), 5000);
  const list = showClosed ? inbox.closed : inbox.open;
  const paused = aiPausedText(inbox.ai);
  const savePref = async (change: Partial<Inbox['prefs']>) => {
    // turning alerts on asks the phone's permission, once (the website asks the browser)
    if (change.desktop_alerts) { const g = await Notifications.getPermissionsAsync().catch(() => null); if (g && !g.granted && g.canAskAgain) await Notifications.requestPermissionsAsync().catch(() => undefined); }
    try { await liveDo('chat_prefs', { ...inbox.prefs, ...change }); } catch { /* the next read shows what is saved */ }
    void refresh();
  };
  return (
    <View testID="chat-inbox" style={{ gap: space.md }}>
      <Text testID="chat-counts" style={type.small}>{inbox.waiting ? <Text style={{ color: color.red }}><Bold>{inbox.waiting} {inbox.waiting === 1 ? 'chat needs' : 'chats need'} a reply</Bold></Text> : 'No chat needs a reply.'}
        {inbox.followup ? ` ${inbox.followup} to follow up by text or email.` : ''} {inbox.on_shift} on shift.
        {' '}Assistant today: {Math.round(inbox.budget.chat_neurons).toLocaleString('en-US')} neurons{typeof inbox.budget.tier_room === 'number' ? `, ${Math.round(inbox.budget.tier_room).toLocaleString('en-US')} left in the live share` : ''}.</Text>
      <Card>
        <Text style={type.label}>Notify me</Text>
        <Check label="Email me when a chat waits (while I am on shift)" on={inbox.prefs.email_when_waiting} onChange={(v) => void savePref({ email_when_waiting: v })} />
        <Check label="Desktop alerts in this browser" on={inbox.prefs.desktop_alerts} onChange={(v) => void savePref({ desktop_alerts: v })} />
      </Card>
      {paused ? <View testID="chat-ai-paused"><Notice tone="warn">{paused}</Notice></View>
        : <Text testID="chat-ai-on" style={type.small}>AI replies on: the assistant answers first and hands over when asked or unsure.</Text>}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Wrap>
        <Chip label={`Open (${inbox.open.length})`} on={!showClosed} onPress={() => setShowClosed(false)} />
        <Chip label="Closed" on={showClosed} onPress={() => setShowClosed(true)} />
      </Wrap>
      {!list.length ? <Small>{showClosed ? 'No chat closed in the last 7 days.' : 'No open chat. New chats appear here as visitors start them.'}</Small> : list.map((c) => (
        <Card key={c.id} testID="chat-item" label={`${c.who}, ${c.number}`} onPress={() => setSel(c.id)} style={sel === c.id ? { borderColor: color.ink, borderWidth: 1.5 } : undefined}>
          <Row style={{ justifyContent: 'space-between' }}><Text style={[type.body, { color: color.ink, flex: 1 }]}><Bold>{c.who}</Bold></Text>{c.unread > 0 ? <Badge label={String(c.unread)} tone="red" /> : null}</Row>
          <Wrap style={{ alignItems: 'center' }}>
            <ChatBadge c={c} />
            {c.status === 'waiting' && !c.followup_at && c.waiting_minutes !== null ? <Text style={[type.small, c.waiting_minutes >= c.target_minutes ? { color: color.red } : null]}>{c.waiting_minutes} min (target {c.target_minutes})</Text> : null}
            {c.assigned_name ? <Small>{c.assigned_name}</Small> : null}
          </Wrap>
          <Small>{c.visitor_typing ? 'typing' : c.last ?? ''}</Small>
          <Small>{c.number} · {agoWords(c.last_message_at)}{c.online ? ' · on the site' : ''}</Small>
        </Card>))}
      {sel ? <ChatThread key={sel} id={sel} portal={p.portal} open={ctx.open} onChange={refresh} /> : <Small>Choose a conversation.</Small>}
    </View>
  );
};

function ChatBadge({ c }: { c: ChatRow }) {
  if (c.followup_at && c.status !== 'closed') return <Tag testID="chat-followup" tone="amber" label="Follow up by text/email" />;
  if (c.status === 'closed') return <Tag label={closedWords(c.closed_reason) ?? STATUS_WORDS.closed} />;
  if (c.needs_reply) return <Tag testID="chat-needs-reply" tone="red" label={c.status === 'waiting' ? STATUS_WORDS.waiting : 'Needs a reply'} />;
  return <Tag tone={c.status === 'human' ? 'dark' : 'amber'} label={STATUS_WORDS[c.status]} />;
}

function ChatThread({ id, portal, open, onChange }: { id: string; portal: 'admin' | 'va'; open: (href: string) => void; onChange: () => void }) {
  const { liveRead, liveDo } = useOps();
  const [t, setT] = useState<Thread | null>(null);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const last = useRef(0);
  const typed = useRef(0);
  const load = useCallback(async () => {
    try {
      const n = await liveRead<Thread>('chat_thread', { id, after: last.current });
      setT(n);
      if (n.messages.length) { last.current = Math.max(last.current, ...n.messages.map((m) => m.id)); setMsgs((o) => [...o, ...n.messages.filter((m) => !o.some((x) => x.id === m.id))]); }
    } catch (e) { setNote(sentence(e, 'Could not load')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  // every 3 seconds in an open conversation
  usePoll(() => void load(), 3000);
  const act = async (action: string, p: Record<string, unknown> = {}) => {
    setBusy(true); setNote('');
    try { await liveDo(action, { id, ...p }); await load(); onChange(); } catch (e) { setNote(sentence(e, 'That did not work')); }
    setBusy(false);
  };
  if (!t) return <Busy rows={2} />;
  const c = t.chat;
  const s = t.session;
  const quote = portal === 'va' ? '/staff/quotes/new' : '/admin/bookings/new';
  const onType = (v: string) => { setText(v); if (Date.now() - typed.current > 3000) { typed.current = Date.now(); void liveDo('chat_typing', { id }).catch(() => undefined); } };
  return (
    <Appear><Card testID="chat-thread">
      <H3>{c.who} <Text style={type.small}>{c.number}</Text></H3>
      <Text testID="thread-status" style={type.small}>{STATUS_WORDS[c.status]}{c.assigned_name ? `: ${c.assigned_name}` : ''}{c.human_reason && c.status !== 'ai' ? ` · ${c.human_reason}` : ''}{c.offline ? ' · left after hours' : ''}{c.followup_at && c.status !== 'closed' ? ' · Follow up by text/email' : ''}{closedWords(c.closed_reason) ? ` · ${closedWords(c.closed_reason)}` : ''}</Text>
      <Wrap style={{ marginVertical: space.sm }}>
        {c.status !== 'closed' && !(c.status === 'human' && t.mine) ? <Button label="Take over" disabled={busy} onPress={() => void act('chat_take')} /> : null}
        {c.status === 'human' ? <Button label="Hand back to the assistant" variant="ghost" disabled={busy} onPress={() => void act('chat_hand_back')} /> : null}
        {c.status !== 'closed' ? <Button label="Close" variant="ghost" disabled={busy} onPress={() => void act('chat_close')} /> : null}
        {c.email ? <Button label="Email the transcript" variant="outline" disabled={busy} onPress={() => void act('chat_transcript').then(() => setNote(`A copy goes to ${c.email}.`))} /> : null}
      </Wrap>
      <View accessibilityLabel="Messages" accessibilityLiveRegion="polite" style={{ gap: space.sm }}>
        {msgs.map((m) => m.sender === 'system' ? (
          <Text key={m.id} style={[type.small, { textAlign: 'center' }]}>{m.meta?.staff_only ? <Bold>Staff note: </Bold> : null}{m.body}</Text>
        ) : (
          <View key={m.id} accessibilityLabel={m.sender} style={{ alignSelf: m.sender === 'visitor' ? 'flex-start' : 'flex-end', maxWidth: '90%', backgroundColor: m.sender === 'visitor' ? color.field : m.sender === 'ai' ? color.track : color.redSoft, borderRadius: 12, padding: space.md, gap: 2 }}>
            <Text style={type.small}>{m.sender === 'visitor' ? c.who : m.sender === 'ai' ? 'Assistant' : m.staff_name ? `Sent by ${m.staff_name}` : m.name} {clock(m.at)}</Text>
            <Text style={type.body}>{m.body}</Text>
            {m.sender === 'ai' && Array.isArray((m.meta as { refused?: string[] })?.refused) ? <Small>A reply was replaced by the rules: {((m.meta as { refused: string[] }).refused).join(', ')}</Small> : null}
          </View>))}
        {c.visitor_typing ? <Small>{c.who} is typing</Small> : null}
      </View>
      {c.status !== 'closed' ? (
        <View style={{ marginTop: space.md }}>
          <Field label="Reply" multiline maxLength={4000} value={text} placeholder={c.status === 'ai' ? 'Replying takes over from the assistant' : 'Write a reply'} onChangeText={onType} />
          <Button label="Send" busy={busy} disabled={!text.trim()} hint={!text.trim() ? 'Type the message first' : undefined} onPress={() => { const body = text; setText(''); void act('chat_reply', { body }); }} />
        </View>) : null}
      {note ? <Text accessibilityLiveRegion="polite" style={type.small}>{note}</Text> : null}
      <H3>The visitor</H3>
      {c.email ? <Text style={type.body}><Bold>Email: </Bold>{c.email}</Text> : null}
      {c.phone ? <Text style={type.body}><Bold>Phone: </Bold>{c.phone}</Text> : null}
      <Text style={type.body}><Bold>Started on: </Bold>{c.page ?? 'the site'}{c.car ? `: ${c.car}` : ''}</Text>
      {s ? <Text style={type.body}><Bold>Now: </Bold>{c.online ? `${s.current_page ?? 'the site'}${s.car ? `: ${s.car}` : ''}` : `left ${agoWords(s.last_seen_at)}`}</Text> : null}
      {s ? <Text style={type.body}><Bold>This visit: </Bold>{s.page_views} pages, visit {s.visit_number}{s.city ? `, ${s.city}` : ''}{s.device ? `, ${s.device}` : ''}</Text> : null}
      {s && typeof s.score === 'number' ? <Text testID="chat-score" style={type.body}><Bold>Likely to book: </Bold>{s.score} of 100{(s.reasons?.length ?? 0) > 0 ? `: ${s.reasons!.map((r) => r.why || r.label).join(', ')}` : ''}</Text> : null}
      {s && s.signals.length > 0 ? <Wrap style={{ marginTop: space.xs }}>{s.signals.map((g, i) => <Tag key={i} label={g.label} />)}</Wrap> : null}
      {t.renter ? (
        <View style={{ marginTop: space.sm }}>
          <Text style={type.body}><Bold>{t.renter.name}</Bold></Text>
          {portal === 'admin' ? <Lnk label="Renter page" onPress={() => open(`/admin/renters/${t.renter!.id}`)} /> : null}
          {t.renter.bookings.map((b) => <Row key={b.number}><Lnk label={b.number} onPress={() => open(`/${portal}/bookings/${encodeURIComponent(b.number)}`)} /><Small>{b.status.replace(/_/g, ' ')}</Small></Row>)}
        </View>) : null}
      {s && s.events.length > 0 ? (
        <View style={{ marginTop: space.sm }}><Text style={type.label}>Pages</Text>
          {s.events.filter((e) => e.kind !== 'page_leave').slice(0, 15).map((e, i) => <Small key={i}>{`${clock(e.at)} ${EVENT_WORDS[e.kind] ?? e.kind}${e.kind === 'page_view' ? ` ${e.page ?? ''}` : ''}${e.car ? `: ${e.car}` : ''}${e.booking_number ? ` (${e.booking_number})` : ''}`}</Small>)}
        </View>) : null}
      <Lnk label={portal === 'va' ? 'New quote' : 'Add a rental'} onPress={() => open(quote)} />
      <Small>for this visitor. If you handled this chat, choose &quot;I sourced this client&quot;; nothing is credited by itself.</Small>
    </Card></Appear>
  );
}
