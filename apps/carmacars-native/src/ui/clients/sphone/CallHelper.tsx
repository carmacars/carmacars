import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear } from '@/ui/kit';
import type { ClientCtx } from '../types';
import { faqSearch, greetingFor, helpParts, type CallHelp, type LiveCall, type Portal } from '../../../../../../web/src/features/caller/model.ts';
import { Ic } from './parts';

// web/src/features/caller/CallHelper.tsx: the Call helper inside the caller pop-up, for someone new on the phone: what
// to say first (HelperGreeting), then one big button per situation with its steps, and a search over the quick answers
// (HelperTools). The words are the Admin's (Settings > Call helper). Hidden with one tap, remembered in this app.

/** Words with their links (to the reader's own portal) and what to say out loud, in quotes, set apart. */
function Rich({ text, portal, ctx }: { text: string; portal: Portal; ctx: ClientCtx }) {
  return <>{helpParts(portal, text).map((p, i) => p.href
    ? <Text key={i} accessibilityRole="link" onPress={() => { if (p.outside) void Linking.openURL(p.href!); else ctx.open(p.href!); }} style={s.link}>{p.text}</Text>
    : p.text.split(/("[^"]+")/).map((x, j) => (/^"[^"]+"$/.test(x) ? <Text key={`${i}-${j}`} style={s.quote}>{x}</Text> : x)))}</>;
}

export function HelperGreeting({ c, help, hidden, onToggle, portal, ctx }: { c: LiveCall; help: CallHelp; hidden: boolean; onToggle: () => void; portal: Portal; ctx: ClientCtx }) {
  return (
    <View style={s.top} testID="call-helper">
      <View style={s.bar}>
        <Text accessibilityRole="header" style={[type.h3, { flex: 1 }]}>Call helper</Text>
        {help.can_edit && portal === 'admin' ? <Pressable accessibilityRole="link" onPress={() => ctx.open('/admin/settings/call-helper')} style={s.small}><Text style={s.link}>Edit</Text></Pressable> : null}
        <Pressable accessibilityRole="button" accessibilityLabel={`${hidden ? 'Show' : 'Hide'} the call helper`} accessibilityState={{ expanded: !hidden }} onPress={onToggle} style={s.small} testID="call-helper-toggle">
          <Text style={[type.small, { color: color.ink, fontFamily: font.semi }]}>{hidden ? 'Show' : 'Hide'}</Text></Pressable>
      </View>
      {!hidden ? <Text style={[type.body, { color: color.ink }]} testID="call-greeting"><Text style={s.sayK}>Say  </Text>{greetingFor(c, help)}</Text> : null}
    </View>
  );
}

export function HelperTools({ help, portal, ctx }: { help: CallHelp; portal: Portal; ctx: ClientCtx }) {
  const [code, setCode] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const sit = help.situations.find((x) => x.code === code) ?? null;
  const found = faqSearch(help.faq, q);
  const typed = q.trim().length > 1;
  return (
    <View style={{ gap: space.md }} testID="call-helper-tools">
      {sit ? (
        <Appear><View style={{ gap: space.sm }} testID="call-steps">
          <Pressable accessibilityRole="button" onPress={() => setCode(null)} style={[s.small, { flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start' }]} testID="call-steps-back">
            <Ic d="M10 3 5 8l5 5" box={16} size={14} w={2} /><Text style={[type.small, { color: color.ink, fontFamily: font.semi }]}>All situations</Text></Pressable>
          <Text accessibilityRole="header" style={type.h3}>{sit.title}</Text>
          {sit.steps.map((x, i) => <Text key={i} style={[type.body, { color: color.ink }]}>{i + 1}. <Rich text={x} portal={portal} ctx={ctx} /></Text>)}
        </View></Appear>
      ) : help.situations.length > 0 ? (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>What is the call about?</Text>
          <View style={s.grid}>{help.situations.map((x) => (
            <Pressable key={x.code} accessibilityRole="button" onPress={() => setCode(x.code)} style={({ pressed }) => [s.sit, pressed && { backgroundColor: color.track }]} testID={`call-sit-${x.code}`}>
              <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{x.title}</Text></Pressable>))}</View>
        </View>
      ) : null}
      {help.faq.length > 0 ? (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>Search the quick answers</Text>
          <TextInput accessibilityLabel="Search the quick answers" value={q} onChangeText={setQ} placeholder="For example: deposit, late, cancel" placeholderTextColor={color.muted}
            autoComplete="off" autoCorrect={false} returnKeyType="search" style={s.input} testID="call-faq-search" />
          {typed ? (found.length ? (
            <View style={{ gap: space.sm }} accessibilityLabel={`${found.length} quick answer${found.length === 1 ? '' : 's'}`} accessibilityLiveRegion="polite" testID="call-faq-results">{found.map((f) => (
              <View key={f.code} style={{ gap: 2 }}><Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{f.q}</Text>
                <Text style={type.body}><Rich text={f.a} portal={portal} ctx={ctx} /></Text></View>))}</View>
          ) : <Text style={type.small} accessibilityLiveRegion="polite" testID="call-faq-none">No quick answer for that. Try another word, or ask an Admin.</Text>) : null}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  top: { gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.field },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  small: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.xs },
  link: { color: color.ink, textDecorationLine: 'underline', fontFamily: font.semi },
  quote: { fontFamily: font.semi, color: color.ink },
  sayK: { fontFamily: font.semi, color: color.red },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sit: { minHeight: TOUCH, flexGrow: 1, flexBasis: '45%', paddingHorizontal: space.md, paddingVertical: space.sm, borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, justifyContent: 'center' },
  input: { borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, minHeight: TOUCH, paddingHorizontal: space.md, fontSize: 16, fontFamily: font.text, color: color.ink, backgroundColor: color.white }
});
