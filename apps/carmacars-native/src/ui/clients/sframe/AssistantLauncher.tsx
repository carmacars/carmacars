import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { Modal, useNewest } from '@/ui/modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { TOUCH, color, font, space, textSize, type } from '@/theme';
import { AskChip, BubbleBox, ChatBar, HAIR, PAGE, RoundButton, said, Typing } from '@/ui/chat';
import { Icon } from '@/ui/icons';
import { Button, Notice, Small, useReducedMotion } from '@/ui/kit';
import { IconTile, Pill, RAISED } from '@/ui/look';
import type { ClientComp } from '../types';
import { HeadButton, useFn } from './parts';

// features/assistant/AssistantLauncher.tsx and the panel it opens (AssistantPanel.tsx): the header's Assistant button and
// the staff assistant. Questions, and Confirm or Cancel on a change card, go to the website's /api/staff/assistant
// (sframe.assistant), so every rule and check is the website's. Nothing changes until Confirm. The website's Ctrl+/
// shortcut is a keyboard's: on the phone the button opens and Close closes.
type Portal = 'admin' | 'va' | 'field';
type Row = { title: string; sub?: string; href?: string };
type Details = Array<{ title: string; rows: Array<{ label: string; value: string }> }>;
type Out =
  | { type: 'text'; text: string }
  | { type: 'results'; title: string; rows: Row[]; empty?: string }
  | { type: 'proposal'; id: string; summary: string; details?: Details }
  | { type: 'question'; text: string; options: string[] }
  | { type: 'draft'; to: 'renter' | 'owner'; name: string; text: string; href: string }
  | { type: 'paused'; text: string };
type Item = { id: string; from: 'me' | 'assistant'; text?: string; out?: Out; decided?: { ok: boolean; text: string } };
let seq = 0;
const nid = () => `a${++seq}`;

const HINTS: Record<Portal, string[]> = {
  admin: ['What needs doing today?', 'Which cars are free from 2026-11-02 to 2026-11-04?', 'Send an offer for the Corolla to Jane Doe, Nov 2 10:00 to Nov 4 10:00', 'What does booking R-000123 owe?'],
  va: ['What needs doing today?', 'Find booking R-000123', 'Add a rental of the Corolla for Jane Doe, Nov 2 10:00 to Nov 4 10:00', 'Create a task: call the renter back about the deposit'],
  field: ['What needs doing today?', 'Who has the Tesla?', 'Is the Corolla free from 2026-11-02 to 2026-11-04?']
};

function describe(o?: Out): string {
  if (!o) return '';
  switch (o.type) {
    case 'text': case 'paused': return o.text;
    case 'results': return `${o.title}: ${o.rows.slice(0, 4).map((r) => r.title).join('; ')}`;
    case 'proposal': return `Proposed: ${o.summary}${o.details?.length ? ` (${o.details.flatMap((d) => d.rows.map((r) => `${r.label} ${r.value}`)).slice(0, 8).join('; ')})` : ''}`;
    case 'question': return o.text;
    case 'draft': return `Draft to ${o.name}: ${o.text}`;
  }
}

export const AssistantLauncher: ClientComp<{ portal: Portal; greeting?: string | null }> = ({ p, ctx }) => {
  const fn = useFn();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ href: string; label: string } | null>(null);
  const log = useRef<ComponentRef<typeof ScrollView>>(null);
  const page = ctx.path.split('?')[0] ?? '';

  // 2990, ask the guide first: the chapter of the page they are on, else their portal's guide
  useEffect(() => {
    if (!open) return;
    let live = true;
    void fn<{ href: string; label: string }>('askGuideFirst', { path: page, portal: p.portal }).then((r) => { if (live && r.ok) setAsk(r.data); });
    return () => { live = false; };
  }, [open, page, p.portal]); // eslint-disable-line react-hooks/exhaustive-deps

  const post = async <T,>(body: Record<string, unknown>): Promise<T> => {
    const r = await fn<T>('assistant', { portal: p.portal, ...body });
    if (!r.ok) throw new Error(r.message || 'The assistant could not answer.');
    return r.data;
  };
  const newest = useNewest(() => log.current?.scrollToEnd({ animated: !reduce }));
  const send = async (q: string) => {
    const t = q.trim();
    if (!t || busy) return;
    const history = items.slice(-6).map((i) => ({ role: i.from === 'me' ? 'user' : 'assistant', text: i.text ?? describe(i.out) }));
    setItems((s) => [...s, { id: nid(), from: 'me', text: t }]);
    setText(''); setBusy(true); newest.now();
    try {
      const j = await post<{ out?: Out[] }>({ text: t, history });
      setItems((s) => [...s, ...(j.out ?? []).map((o) => ({ id: nid(), from: 'assistant' as const, out: o }))]);
    } catch (e) {
      setItems((s) => [...s, { id: nid(), from: 'assistant', out: { type: 'text', text: e instanceof Error ? e.message : 'The assistant could not answer.' } }]);
    } finally { setBusy(false); }
  };
  const decide = async (item: Item, confirm: boolean) => {
    if (item.out?.type !== 'proposal' || busy) return;
    setBusy(true);
    try {
      const j = await post<{ ok: boolean; text: string }>(confirm ? { confirm: item.out.id } : { cancel: item.out.id });
      setItems((s) => s.map((x) => (x.id === item.id ? { ...x, decided: { ok: j.ok, text: j.text } } : x)));
      if (j.ok && confirm) ctx.reload();
    } catch (e) {
      setItems((s) => s.map((x) => (x.id === item.id ? { ...x, decided: { ok: false, text: e instanceof Error ? e.message : 'Not done.' } } : x)));
    } finally { setBusy(false); }
  };
  const go = (href: string) => { setOpen(false); ctx.open(href); };

  return (<>
    <HeadButton g="chat" label="Assistant" onPress={() => setOpen(true)} expanded={open} testID="assistant-open" />
    <Modal visible={open} animationType={reduce ? 'none' : 'slide'} presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : undefined} onRequestClose={() => setOpen(false)}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.panel, { paddingTop: Platform.OS === 'ios' ? space.md : insets.top + space.sm }]} testID="assistant-panel">
        <View style={s.head}>
          <IconTile icon="spark" size={36} tone="red" />
          <Text accessibilityRole="header" style={[type.h3, { flex: 1, minWidth: 0, fontSize: textSize.title, lineHeight: 25 }]}>Assistant</Text>
          <RoundButton icon="close" label="Close" onPress={() => setOpen(false)} testID="assistant-close" size={34} />
        </View>
        <ScrollView ref={log} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: items.length ? 'flex-end' : 'flex-start', paddingHorizontal: space.lg, paddingVertical: space.md }} keyboardShouldPersistTaps="handled" accessibilityLabel="Conversation"
          onScroll={newest.onScroll} scrollEventThrottle={16} onContentSizeChange={items.length ? newest.onContentSizeChange : undefined} testID="assistant-log">
          {!items.length ? (
            <View style={{ gap: 10 }}>
              <Text style={[type.h2, { marginTop: 8 }]} testID={p.greeting ? 'assistant-greeting' : undefined}>{p.greeting ? `Hi ${p.greeting}.` : 'What can I do for you?'}</Text>
              <Text style={s.lead}>Ask about today&apos;s work, or tell it what to change. Nothing runs until you confirm.</Text>
              {HINTS[p.portal].map((h, i) => <AskChip key={h} text={h} icon={(['check', 'search', 'pencil', 'money'] as const)[i % 4]} onPress={() => void send(h)} />)}
              {ask ? (
                <Pressable accessibilityRole="link" onPress={() => go(ask.href)} style={s.guide} testID="assistant-guide-first"><Icon name="book" size={18} tint={color.groupedText} />
                  <Text style={[s.lead, { flex: 1, minWidth: 0, fontSize: textSize.sm, lineHeight: 19 }]}>Ask the guide first: <Text style={s.link}>{ask.label}</Text></Text></Pressable>
              ) : null}
            </View>
          ) : null}
          {items.map((i) => (i.from === 'me'
            ? <BubbleBox key={i.id} mine testID="assistant-me"><Text style={said(true)}>{i.text}</Text></BubbleBox>
            : <Card key={i.id} item={i} busy={busy} onDecide={decide} onPick={(t) => void send(t)} onOpen={go} />))}
          {busy ? <Typing label="Working" testID="assistant-busy" /> : null}
        </ScrollView>
        <View style={{ backgroundColor: color.white, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR, paddingBottom: insets.bottom }}>
          <ChatBar value={text} onChange={setText} onSend={() => void send(text)} canSend={!!text.trim()} busy={busy} placeholder="Ask, or tell it what to do" label="Ask the assistant" max={1000} inputID="assistant-input" sendID="assistant-send" />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </>);
};

function Card({ item, busy, onDecide, onPick, onOpen }: { item: Item; busy: boolean; onDecide: (i: Item, c: boolean) => void; onPick: (t: string) => void; onOpen: (href: string) => void }) {
  const o = item.out!;
  const [copied, setCopied] = useState(false);
  switch (o.type) {
    case 'text': return <BubbleBox mine={false} testID="assistant-text"><Text selectable style={said(false)}>{o.text}</Text></BubbleBox>;
    case 'paused': return <View style={{ marginTop: 10 }}><Notice tone="warn">{o.text}</Notice></View>;
    case 'question': return (
      <View style={{ gap: space.sm }} testID="assistant-question"><BubbleBox mine={false}><Text style={said(false)}>{o.text}</Text></BubbleBox>
        {o.options.map((x) => <AskChip key={x} text={x} icon="tick" onPress={() => { if (!busy) onPick(x); }} />)}</View>);
    case 'results': return (
      <View style={[RAISED, s.card]} testID="assistant-results"><Text style={s.title}>{o.title}</Text>
        {o.rows.length ? o.rows.map((r, n) => (
          <Pressable key={n} disabled={!r.href} accessibilityRole={r.href ? 'link' : undefined} onPress={() => onOpen(r.href!)} style={({ pressed }) => [s.row, n > 0 && s.line, pressed && { opacity: 0.6 }]}>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.strong}>{r.title}</Text>{r.sub ? <Small>{r.sub}</Small> : null}</View>
            {r.href ? <Icon name="next" size={16} tint={color.groupedMark} /> : null}
          </Pressable>)) : <Small>{o.empty ?? 'Nothing found.'}</Small>}
      </View>);
    case 'draft': return (
      <View style={[RAISED, s.card]} testID="assistant-draft"><Text style={s.title}>Draft for {o.name} ({o.to})</Text>
        <Text style={[type.body, s.draft]} selectable>{o.text}</Text>
        <Button label={copied ? 'Copied' : 'Copy'} variant="outline" onPress={() => { void Clipboard.setStringAsync(o.text).then(() => setCopied(true)).catch(() => setCopied(false)); }} style={{ marginBottom: 0 }} />
        <Pressable accessibilityRole="link" onPress={() => onOpen(o.href)} style={s.hint}><Text style={[type.small, s.link]}>Open to send it yourself</Text></Pressable>
      </View>);
    case 'proposal': return (
      <View style={[RAISED, s.card]} testID="assistant-proposal"><Pill label="Confirm this change" tone="warn" />
        <Text style={[s.strong, { fontSize: textSize.lead, lineHeight: 23 }]} testID="assistant-summary">{o.summary}</Text>
        {o.details?.map((sec) => (
          <View key={sec.title} style={{ gap: 2 }} testID="assistant-details">
            <Text style={type.label}>{sec.title}</Text>
            {sec.rows.map((r, n) => <View key={n} style={s.kv}><Text style={[type.small, { flexShrink: 0, maxWidth: '45%' }]}>{r.label}</Text><Text style={[type.small, { color: color.ink, flex: 1, flexShrink: 1, textAlign: 'right' }]}>{r.value}</Text></View>)}
          </View>))}
        {item.decided
          ? <Text style={[type.small, !item.decided.ok && { color: color.redPressed }]} accessibilityLiveRegion="polite" testID="assistant-decided">{item.decided.text}</Text>
          : <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="Confirm" disabled={busy} onPress={() => onDecide(item, true)} testID="assistant-confirm" style={{ flex: 1, marginBottom: 0 }} />
              <Button label="Cancel" variant="ghost" disabled={busy} onPress={() => onDecide(item, false)} testID="assistant-cancel" style={{ flex: 1, marginBottom: 0 }} />
            </View>}
      </View>);
  }
}

const s = StyleSheet.create({
  panel: { flex: 1, backgroundColor: PAGE },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: space.lg, paddingRight: 10, paddingBottom: 10 },
  lead: { fontFamily: font.text, fontSize: textSize.body, lineHeight: 22, color: color.groupedText },
  guide: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: TOUCH, marginTop: 4 },
  link: { color: color.ink, fontFamily: font.semi },
  hint: { minHeight: TOUCH, justifyContent: 'center' },
  card: { padding: 14, gap: 10, marginTop: 10 },
  title: { fontFamily: font.display, fontSize: textSize.lead, lineHeight: 22, color: color.ink },
  strong: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 6 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR },
  kv: { flexDirection: 'row', gap: space.sm, justifyContent: 'space-between' },
  draft: { backgroundColor: PAGE, borderRadius: 12, padding: 12 }
});
