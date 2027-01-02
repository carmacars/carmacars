import { useNewest } from '@/ui/modal';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PullActions } from '@/ui/screen/pull-actions';
import { Stack, useIsFocused } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useApp } from '@/app-state';
import { AI_NO, mayUseAi } from '@/ai-permission';
import { getFlag, setFlag } from '@/native';
import { aiWriting, CARD, CHAT, chatStatus, contactAsk, typeAsk, withoutCarLines, type ChatConv, type ChatMsg } from '@/shared';
import { ChatAsk, ChatCars, ChatTypes, useTastes } from '@/ui/chat-cars';
import { color, font, space, textSize, type } from '@/theme';
import { AskChip, BubbleBox, ChatBar, HAIR, PAGE, said, SysLine, Typing, Under } from '@/ui/chat';
import { Icon, type IconName } from '@/ui/icons';
import { Button, Check, Field, Notice } from '@/ui/kit';
import { IconTile, RAISED } from '@/ui/look';

// REQ-844: the website's live chat (features/live/ChatWidget.tsx) as an app screen: the same /api/chat actions, the same
// words and rules (features/live/chat-words.ts). The conversation's secret stays on this phone (secure storage).
type Msg = ChatMsg & { id: number; name?: string | null };
type Conv = ChatConv & { number: string };
type Poll = { ok: boolean; error?: string; number: string; status: Conv['status']; offline: boolean; staff_typing: boolean; has_contact: boolean; agent: string | null; messages: Msg[] };

/** What people ask first: one tap asks it. */
const ASKS: Array<[IconName, string]> = [['car', 'Which cars are available this weekend?'], ['file', 'What do I need to rent a car?'], ['money', 'What does a rental cost with everything in?'], ['map', 'Do you deliver to the airport?']];
const at = (iso: string) => new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const { config } = useApp();
  const [conv, setConv] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState('');
  const [skipped, setSkipped] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  // REQ-1429: the car types of the site, for the first buttons of a new chat
  const [types, setTypes] = useState<string[]>([]);
  const last = useRef(0);
  const log = useRef<{ scrollToEnd: (o?: { animated?: boolean }) => void } | null>(null);

  const post = useCallback(async <T,>(body: Record<string, unknown>): Promise<T> => {
    const r = await fetch(`${config!.site_url}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return (await r.json()) as T;
  }, [config]);

  const merge = useCallback((p: Poll) => {
    if (!p.ok) { if (p.error === 'not_found') { void setFlag('chat.token', null); setConv(null); setMsgs([]); last.current = 0; } return; }
    setConv((c) => (c ? { ...c, number: p.number, status: p.status, offline: p.offline, has_contact: p.has_contact, agent: p.agent } : c));
    setTyping(Boolean(p.staff_typing));
    const fresh = (p.messages ?? []).filter((m) => m.id > last.current);
    if (fresh.length) { last.current = Math.max(last.current, ...fresh.map((m) => m.id)); setMsgs((o) => [...o.filter((m) => !m.pending), ...fresh]); }
    if (p.status === 'closed') void setFlag('chat.token', null);
  }, []);

  // a conversation already going on this phone
  useEffect(() => { void getFlag('chat.token').then((t) => { if (t && /^[0-9a-f]{64}$/.test(t)) setConv({ token: t, number: '', status: 'ai' }); }); }, []);
  // new messages every few seconds while the chat is open and in front
  const front = useIsFocused();
  useEffect(() => {
    if (!conv?.token || !config || !front) return;
    const tick = () => void post<Poll>({ action: 'poll', token: conv.token, after: last.current }).then(merge).catch(() => undefined);
    tick();
    const t = setInterval(tick, 4000);
    return () => clearInterval(t);
  }, [conv?.token, config, post, merge, front]);

  // pulled down: the messages are read again now, not at the next tick
  const [reading, setReading] = useState(false);
  const again = () => {
    if (!conv?.token) return;
    setReading(true);
    void post<Poll>({ action: 'poll', token: conv.token, after: last.current }).then(merge).catch(() => undefined).finally(() => setReading(false));
  };

  const start = async (): Promise<Conv | null> => {
    let vid = await getFlag('chat.vid');
    if (!vid) { vid = Crypto.randomUUID(); await setFlag('chat.vid', vid); }
    const r = await post<{ ok: boolean; error?: string; token: string; number: string; status: Conv['status']; has_contact: boolean; messages: Msg[]; types?: string[] }>({ action: 'open', vid, page: '/app', device: 'phone', token: conv?.token });
    if (!r.ok || !r.token) { setError(r.error === 'limited' ? CHAT.limited : CHAT.unavailable); return null; }
    await setFlag('chat.token', r.token);
    setTypes(r.types ?? []);
    const c: Conv = { token: r.token, number: r.number, status: r.status, has_contact: r.has_contact };
    last.current = 0; setMsgs([]); setConv(c);
    merge({ ok: true, number: r.number, status: r.status, offline: false, staff_typing: false, has_contact: r.has_contact, agent: null, messages: r.messages ?? [] });
    return c;
  };
  const newest = useNewest(() => log.current?.scrollToEnd({ animated: true }));
  const send = async (ask?: string) => {
    const body = (ask ?? text).trim();
    if (!body || busy) return;
    setError('');
    if (!(await mayUseAi('chat'))) { setError(AI_NO.chat); return; }
    setBusy(true);
    try {
      const c = conv && conv.status !== 'closed' ? conv : await start();
      if (!c) return;
      setText(''); newest.now();
      setMsgs((o) => [...o, { id: Number.MAX_SAFE_INTEGER, sender: 'visitor', body, at: new Date().toISOString(), pending: true }]);
      merge(await post<Poll>({ action: 'send', token: c.token, body, after: last.current }));
    } catch { setError('Not sent. Check your connection and try again.'); } finally { setBusy(false); }
  };
  const tastes = useTastes(conv?.token, post);
  const person = async () => { if (conv) merge(await post<Poll>({ action: 'person', token: conv.token, after: last.current }).catch(() => ({ ok: false }) as Poll)); };
  const end = async () => { if (conv) { await post({ action: 'end', token: conv.token }).catch(() => undefined); await setFlag('chat.token', null); setConv((c) => (c ? { ...c, status: 'closed' } : c)); } };

  const { ask, offer, must } = contactAsk(conv, msgs, skipped, opened);
  const writing = !typing && aiWriting(conv?.status, msgs);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: PAGE }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} low={insets.bottom}>
      <Stack.Screen options={{ title: CHAT.title }} />
      {msgs.length ? <View style={s.status}>
        <View style={[s.live, conv?.status === 'closed' && { backgroundColor: color.mark }]} />
        <Text style={s.statusT} testID="chat-status">{chatStatus(conv)}</Text>
      </View> : null}
      <PullActions onRefresh={again} refreshing={reading} testID="chat-pull" grouped still flush list={(pl) => (
      <ScrollView {...pl} ref={log as never} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, padding: space.lg, justifyContent: msgs.length ? 'flex-end' : 'center' }} onScroll={(e) => { pl.onScroll(e); newest.onScroll(e); }} onContentSizeChange={msgs.length ? newest.onContentSizeChange : undefined} testID="chat-log">
        {!msgs.length && !conv ? (
          <View style={{ gap: 10, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
            <View style={{ alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <IconTile icon="chat" size={72} tone="red" />
              <Text accessibilityRole="header" style={[type.h2, { textAlign: 'center' }]}>How can we help?</Text>
              <Text style={s.hello}>{CHAT.hello}</Text>
            </View>
            {ASKS.map(([icon, q]) => <AskChip key={q} icon={icon} text={q} onPress={() => void send(q)} />)}
            <Text style={s.foothint} testID="chat-status">{chatStatus(conv)}</Text>
          </View>) : null}
        {msgs.map((m, i) => {
          if (m.sender === 'system') return <SysLine key={m.id}>{m.body}</SysLine>;
          const mine = m.sender === 'visitor';
          const same = (o?: Msg) => !!o && o.sender === m.sender && o.name === m.name;
          const first = !same(msgs[i - 1]), last = !same(msgs[i + 1]);
          return (
            <View key={m.id}>
              <BubbleBox mine={mine} first={first} last={last}><Text selectable style={said(mine)}>{withoutCarLines(m.body, m.ui)}</Text></BubbleBox>
              {last ? <Under mine={mine}>{`${mine ? '' : `${m.sender === 'ai' ? 'CarmaCars assistant' : m.name ?? 'CarmaCars'} · `}${m.pending ? 'Sending' : at(m.at)}`}</Under> : null}
              {m.ui?.cars ? <ChatCars cars={m.ui.cars} tastes={tastes} onSay={(w) => void send(w)} disabled={busy || conv?.status === 'closed'} /> : null}
              {/* the buttons answer the last question only */}
              {m.ui?.ask && i === msgs.length - 1 && conv?.status !== 'closed' ? <ChatAsk ui={m.ui} onSay={(w) => void send(w)} busy={busy} /> : null}
            </View>);
        })}
        {!msgs.some((m) => m.sender === 'visitor') && types.length > 0 && conv?.status === 'ai' ? <ChatTypes types={types} label={CARD.find} onPick={(t) => void send(typeAsk(t))} /> : null}
        {typing ? <Typing label={CHAT.typing(conv?.agent)} testID="chat-typing" /> : null}
        {writing ? <Typing label={CHAT.writing} testID="chat-ai-writing" /> : null}
        {offer ? (
          <View style={[RAISED, s.offer]}>
            <Pressable accessibilityRole="button" onPress={() => setOpened(true)} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
              <IconTile icon="mail" size={36} /><Text style={{ flex: 1, minWidth: 0, fontFamily: font.medium, fontSize: textSize.sub, lineHeight: 20, color: color.ink }}>{CHAT.offer}</Text></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={() => setSkipped(conv!.token)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Icon name="close" size={18} tint={color.mark} /></Pressable>
          </View>
        ) : null}
        {ask && conv ? <ContactForm token={conv.token} post={post} onDone={() => setConv({ ...conv, has_contact: true })} onSkip={must ? undefined : () => setOpened(false)} /> : null}
      </ScrollView>)}>{null}</PullActions>
      {error ? <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}><Notice tone="bad">{error}</Notice></View> : null}
      <View style={[s.foot, { paddingBottom: insets.bottom }]}>
        {conv?.status === 'closed' ? <View style={{ padding: 12 }}><Button label={CHAT.fresh} onPress={() => { setConv(null); setMsgs([]); }} style={{ marginBottom: 0 }} /></View> : (<>
          {conv ? (
            <View style={s.acts}>
              {conv.status === 'ai' ? <Pressable accessibilityRole="button" onPress={() => void person()} hitSlop={{ top: 4, bottom: 4 }} style={s.act}><Icon name="user" size={16} /><Text style={s.actT}>{CHAT.person}</Text></Pressable> : null}
              <Pressable accessibilityRole="button" onPress={() => void end()} hitSlop={{ top: 4, bottom: 4 }} style={s.act}><Text style={s.actT}>{CHAT.end}</Text></Pressable>
            </View>
          ) : null}
          <ChatBar value={text} onChange={setText} onSend={() => void send()} canSend={!!text.trim()} busy={busy} placeholder={CHAT.placeholder} label={CHAT.placeholder} sendLabel={CHAT.send} max={2000} inputID="chat-input" sendID="chat-send" />
        </>)}
      </View>
    </KeyboardAvoidingView>
  );
}

function ContactForm({ token, post, onDone, onSkip }: { token: string; post: <T>(b: Record<string, unknown>) => Promise<T>; onDone: () => void; onSkip?: () => void }) {
  const [v, setV] = useState({ name: '', email: '', phone: '', transcript: false });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!v.email.trim() && !v.phone.trim()) { setErr(CHAT.needContact); return; }
    setBusy(true); setErr('');
    const r = await post<{ ok: boolean; error?: string }>({ action: 'contact', token, ...v }).catch(() => ({ ok: false, error: 'Try again.' }));
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Try again.'); else onDone();
  };
  return (
    <View style={[RAISED, s.contact]} testID="chat-contact">
      <Text style={{ fontFamily: font.medium, fontSize: textSize.sub, lineHeight: 21, color: color.ink }}>{CHAT.contactLead}</Text>
      <Field label="Name" value={v.name} onChangeText={(t) => setV({ ...v, name: t })} autoComplete="name" />
      <Field label="Email" value={v.email} onChangeText={(t) => setV({ ...v, email: t })} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <Field label="Phone" value={v.phone} onChangeText={(t) => setV({ ...v, phone: t })} keyboardType="phone-pad" autoComplete="tel" error={err || null} />
      <Check label={CHAT.transcript} on={v.transcript} onChange={(t) => setV({ ...v, transcript: t })} />
      <Button label={CHAT.sendDetails} onPress={() => void submit()} busy={busy} />
      {onSkip ? <Button label={CHAT.notNow} variant="outline" onPress={onSkip} testID="chat-contact-close" /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.lg, paddingVertical: 10, backgroundColor: color.white, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: HAIR },
  statusT: { flex: 1, minWidth: 0, fontFamily: font.medium, fontSize: textSize.xs, lineHeight: 18, color: color.groupedText },
  live: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.go },
  hello: { fontFamily: font.text, fontSize: 16, lineHeight: 22, color: color.groupedText, textAlign: 'center', maxWidth: 300 },
  foothint: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 18, color: color.groupedText, textAlign: 'center', marginTop: 8 },
  offer: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingVertical: 8, marginTop: 14 },
  contact: { padding: 14, gap: space.sm, marginTop: 14 },
  foot: { backgroundColor: color.white, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  act: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: PAGE },
  actT: { fontFamily: font.semi, fontSize: 14, color: color.ink }
});
