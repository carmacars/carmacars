import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PullActions } from '@/ui/screen/pull-actions';
import { Stack } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useApp } from '@/app-state';
import { getFlag, setFlag } from '@/native';
import { aiWriting, CHAT, chatStatus, contactAsk, type ChatConv, type ChatMsg } from '@/shared';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Icon } from '@/ui/icons';
import { Button, Check, Field, Small } from '@/ui/kit';

// REQ-844: the website's live chat (features/live/ChatWidget.tsx) as an app screen: the same /api/chat actions, the same
// words and rules (features/live/chat-words.ts). The conversation's secret stays on this phone (secure storage).
type Msg = ChatMsg & { id: number; name?: string | null };
type Conv = ChatConv & { number: string };
type Poll = { ok: boolean; error?: string; number: string; status: Conv['status']; offline: boolean; staff_typing: boolean; has_contact: boolean; agent: string | null; messages: Msg[] };

export default function ChatScreen() {
  const { config } = useApp();
  const [conv, setConv] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState('');
  const [skipped, setSkipped] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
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
  // new messages every few seconds while the chat is open
  useEffect(() => {
    if (!conv?.token || !config) return;
    const tick = () => void post<Poll>({ action: 'poll', token: conv.token, after: last.current }).then(merge).catch(() => undefined);
    tick();
    const t = setInterval(tick, 4000);
    return () => clearInterval(t);
  }, [conv?.token, config, post, merge]);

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
    const r = await post<{ ok: boolean; error?: string; token: string; number: string; status: Conv['status']; has_contact: boolean; messages: Msg[] }>({ action: 'open', vid, page: '/app', device: 'phone', token: conv?.token });
    if (!r.ok || !r.token) { setError(r.error === 'limited' ? CHAT.limited : CHAT.unavailable); return null; }
    await setFlag('chat.token', r.token);
    const c: Conv = { token: r.token, number: r.number, status: r.status, has_contact: r.has_contact };
    last.current = 0; setMsgs([]); setConv(c);
    merge({ ok: true, number: r.number, status: r.status, offline: false, staff_typing: false, has_contact: r.has_contact, agent: null, messages: r.messages ?? [] });
    return c;
  };
  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true); setError('');
    try {
      const c = conv && conv.status !== 'closed' ? conv : await start();
      if (!c) return;
      setText('');
      setMsgs((o) => [...o, { id: Number.MAX_SAFE_INTEGER, sender: 'visitor', body, at: new Date().toISOString(), pending: true }]);
      merge(await post<Poll>({ action: 'send', token: c.token, body, after: last.current }));
    } catch { setError('Not sent. Check your connection and try again.'); } finally { setBusy(false); }
  };
  const person = async () => { if (conv) merge(await post<Poll>({ action: 'person', token: conv.token, after: last.current }).catch(() => ({ ok: false }) as Poll)); };
  const end = async () => { if (conv) { await post({ action: 'end', token: conv.token }).catch(() => undefined); await setFlag('chat.token', null); setConv((c) => (c ? { ...c, status: 'closed' } : c)); } };

  const { ask, offer, must } = contactAsk(conv, msgs, skipped, opened);
  const writing = !typing && aiWriting(conv?.status, msgs);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.white }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: CHAT.title }} />
      <Text style={[type.small, s.status]} testID="chat-status">{chatStatus(conv)}</Text>
      <PullActions onRefresh={again} refreshing={reading} testID="chat-pull" list={(pl) => (
      <ScrollView {...pl} ref={log as never} contentContainerStyle={{ padding: space.lg, gap: space.sm }} onContentSizeChange={() => log.current?.scrollToEnd({ animated: true })} testID="chat-log">
        {!msgs.length ? <Text style={s.sys}>{CHAT.hello}</Text> : null}
        {msgs.map((m) => m.sender === 'system' ? <Text key={m.id} style={s.sys}>{m.body}</Text> : (
          <View key={m.id} style={[s.bubble, m.sender === 'visitor' ? s.mine : s.theirs]}>
            {m.sender !== 'visitor' ? <Text style={s.from}>{m.sender === 'ai' ? 'CarmaCars assistant' : m.name ?? 'CarmaCars'}</Text> : null}
            <Text style={{ fontFamily: font.text, fontSize: 16, color: m.sender === 'visitor' ? color.white : color.black }}>{m.body}</Text>
          </View>
        ))}
        {typing ? <Text style={s.sys} testID="chat-typing">{CHAT.typing(conv?.agent)}</Text> : null}
        {writing ? <Text style={s.sys} testID="chat-ai-writing">{CHAT.writing}</Text> : null}
        {offer ? (
          <View style={s.offer}>
            <Text style={{ flex: 1, fontFamily: font.medium }} onPress={() => setOpened(true)}>{CHAT.offer}</Text>
            <Pressable accessibilityLabel="Dismiss" onPress={() => setSkipped(conv!.token)} hitSlop={8}><Icon name="close" size={20} /></Pressable>
          </View>
        ) : null}
        {ask && conv ? <ContactForm token={conv.token} post={post} onDone={() => setConv({ ...conv, has_contact: true })} onSkip={must ? undefined : () => setOpened(false)} /> : null}
      </ScrollView>)}>{null}</PullActions>
      {error ? <Text style={[type.small, { color: color.red, paddingHorizontal: space.lg }]} accessibilityRole="alert">{error}</Text> : null}
      {conv?.status === 'closed' ? (
        <View style={s.foot}><Button label={CHAT.fresh} onPress={() => { setConv(null); setMsgs([]); }} /></View>
      ) : (
        <View style={s.foot}>
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
            <TextInput value={text} onChangeText={setText} placeholder={CHAT.placeholder} placeholderTextColor={color.muted} multiline maxLength={2000}
              accessibilityLabel={CHAT.placeholder} style={s.input} testID="chat-input" />
            <Pressable accessibilityRole="button" onPress={() => void send()} disabled={busy || !text.trim()} style={[s.send, (busy || !text.trim()) && { opacity: 0.5 }]} testID="chat-send">
              <Text style={{ color: color.white, fontFamily: font.semi }}>{CHAT.send}</Text>
            </Pressable>
          </View>
          {conv ? (
            <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.sm }}>
              {conv.status === 'ai' ? <Text accessibilityRole="button" style={s.link} onPress={() => void person()}>{CHAT.person}</Text> : null}
              <Text accessibilityRole="button" style={s.link} onPress={() => void end()}>{CHAT.end}</Text>
            </View>
          ) : null}
        </View>
      )}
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
    <View style={s.contact} testID="chat-contact">
      <Small>{CHAT.contactLead}</Small>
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
  status: { paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  sys: { fontFamily: font.text, fontSize: 14, color: color.muted, textAlign: 'center' },
  bubble: { maxWidth: '85%', borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm },
  mine: { alignSelf: 'flex-end', backgroundColor: color.black },
  theirs: { alignSelf: 'flex-start', backgroundColor: color.field },
  from: { fontFamily: font.semi, fontSize: 12, color: color.muted, marginBottom: 2 },
  offer: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md },
  contact: { borderWidth: 1, borderColor: color.line, borderRadius: radius.lg, padding: space.md, gap: space.sm },
  foot: { padding: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  input: { flex: 1, minHeight: TOUCH, maxHeight: 120, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 12, fontFamily: font.text, fontSize: 16, color: color.black },
  send: { minHeight: TOUCH, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  link: { fontFamily: font.semi, color: color.black, textDecorationLine: 'underline', paddingVertical: 6 }
});
