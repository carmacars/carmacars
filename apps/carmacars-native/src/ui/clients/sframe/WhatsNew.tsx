import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ClientComp } from '../types';
import { color, radius, space, type } from '@/theme';
import { getFlag, setFlag } from '@/native';
import { Button } from '@/ui/kit';
import { subscribeVoice, voiceState } from '../sphone/voice';
import { useOnTop } from '../sphone/parts';
import { covers, endReached, mayDismiss, mustRead, mustWait, seenMark, WORDS } from '../../../../../../web/src/features/whats-new/gate.ts';
import { prettyDate } from '../../../../../../web/src/lib/whats-new.ts';
import { HeadButton, HeadCompact, useFn } from './parts';

// features/whats-new/WhatsNewStaff.tsx in the app (REQ-1303), with the website's rules (web gate.ts): staff read to the end
// before Got it, it opens as a page opens, and it waits for a call, a check-in, a signature and the Academy. Every portal
// page of the app carries it, so what this phone already answered is kept here for all of them (and for the next start).
type Props = { portal: string; who: string; release: string; date: string; summary: string; items: string[]; autoOpen: boolean };
const done: Record<string, string> = {};
const FLAG = 'wn.seen';

export const WhatsNew: ClientComp<Props> = ({ p, ctx }) => {
  const mode = useContext(HeadCompact);
  const fn = useFn();
  const room = useSafeAreaInsets();
  const onTop = useOnTop();
  const phase = useSyncExternalStore(subscribeVoice, () => voiceState().phase);
  const [open, setOpen] = useState<false | 'auto' | 'own'>(false);
  const [seenEnd, setSeenEnd] = useState(false);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const at = useRef({ top: 0, view: 0, full: 0 });
  const must = mustRead(p.portal);
  const can = mayDismiss({ must, own: open === 'own', seenEnd });
  const held = must && mustWait(ctx.path, phase);
  const who = `${p.portal}:${p.who}`;
  const check = (o: Partial<{ top: number; view: number; full: number }>) => {
    Object.assign(at.current, o);
    if (endReached(at.current.top, at.current.view, at.current.full)) setSeenEnd(true);
  };
  const save = useCallback(() => {
    done[who] = seenMark(p.date, p.release);
    void setFlag(FLAG, `${who}|${done[who]}`);
    void fn('whatsNewSeen', { portal: p.portal, release: p.release }).catch(() => null);
  }, [who, p.date, p.release, p.portal]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = (how: 'auto' | 'own') => { at.current = { top: 0, view: 0, full: 0 }; setOpen(how); };

  // as a page opens or comes back to the front, unless this phone already has the Got it (a save that failed is sent again)
  useEffect(() => {
    if (mode !== 'quiet' || !p.autoOpen || !onTop) return;
    let off = false;
    void (async () => {
      if (!done[who]) { const f = await getFlag(FLAG); if (f?.startsWith(`${who}|`)) { done[who] = f.slice(who.length + 1); if (covers(done[who], p.date, p.release)) save(); } }
      if (off || covers(done[who], p.date, p.release) || mustWait(ctx.path, voiceState().phase)) return;
      show('auto');
      if (!must) save();
    })();
    return () => { off = true; };
  }, [mode, p.autoOpen, onTop, ctx.path, who, p.date, p.release, must, save]);
  // a call starts under it, or another page comes to the front: it steps aside until the next page
  useEffect(() => { if (held || !onTop) setOpen((o) => (o === 'auto' ? false : o)); }, [held, onTop]);

  const close = () => { if (seenEnd && !covers(done[who], p.date, p.release)) save(); setOpen(false); };
  return (
    <>
      <HeadButton g="new" label={WORDS.title} onPress={() => show('own')} testID="whats-new-link" />
      <Modal visible={!!open} transparent animationType="slide" supportedOrientations={['portrait', 'landscape']} onRequestClose={() => { if (can) close(); }}>
        <View style={s.back} accessibilityViewIsModal>
          <View style={s.card} testID="whats-new">
            <ScrollView ref={list} style={s.list} contentContainerStyle={{ padding: space.lg }} testID="whats-new-list" accessibilityLabel={WORDS.list} scrollEventThrottle={32}
              onScroll={(e) => check({ top: e.nativeEvent.contentOffset.y, view: e.nativeEvent.layoutMeasurement.height, full: e.nativeEvent.contentSize.height })}
              onLayout={(e) => check({ view: e.nativeEvent.layout.height })} onContentSizeChange={(_, h) => check({ full: h })}>
              <Text style={type.small}>{prettyDate(p.date)}</Text>
              <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{WORDS.title}</Text>
              <Text style={[type.small, { marginBottom: space.md }]}>{p.summary}</Text>
              {p.items.map((t, i) => (
                <View key={i} style={s.item}><Text style={type.body}>{'•'}</Text><Text style={[type.body, { flex: 1 }]}>{t}</Text></View>
              ))}
            </ScrollView>
            <View style={[s.foot, { paddingBottom: space.md + room.bottom }]}>
              {/* the cue reads on by one screen, so a screen reader or a switch always gets to the end */}
              {can ? null : <Button variant="text" label={WORDS.cue} testID="whats-new-cue" onPress={() => list.current?.scrollTo({ y: at.current.top + at.current.view * 0.8, animated: true })} />}
              <Button label={WORDS.done} disabled={!can} onPress={close} testID="whats-new-dismiss" />
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const s = StyleSheet.create({
  back: { flex: 1, justifyContent: 'flex-end', backgroundColor: color.scrim },
  card: { maxHeight: '85%', width: '100%', maxWidth: 576, alignSelf: 'center', backgroundColor: color.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: 'hidden' },
  list: { flexShrink: 1 },
  item: { flexDirection: 'row', gap: space.sm, marginBottom: space.sm },
  foot: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }
});
