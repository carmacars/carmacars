import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePortalAct } from '@/api/portal';
import { color, font, radius, shadow, space, TOUCH, type } from '@/theme';
import { Appear, Button, useReducedMotion } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { RenterNotes } from '../leads/RenterNotes';
import { clockTo } from '../../../../../../web/src/lib/clock.ts';
import {
  CALLER_POLL_MS, KIND_WORDS, balanceWords, bookingHref, bookingWords, callState, callTimer, callTimerWords, callerTitle, depositWords, pruneDismissed, renterHref,
  splitCalls, visibleCalls, type CallHelp, type CallerLive, type LiveCall, type Portal
} from '../../../../../../web/src/features/caller/model.ts';
import { Icon, type IconName } from '@/ui/icons';
import { Avatar, IconTile, Pill } from '@/ui/look';
import { HelperGreeting, HelperTools } from './CallHelper';
import { CROSS, Ic, MINIMIZE, useAnnounce, useOnTop } from './parts';
import { onCallStarted, phoneDo, phoneRead, setVoiceAct, subscribeVoice, voiceState } from './voice';

// web/src/features/caller/CallerPopup.tsx: who is calling (0800), on every page of the Admin portal and of customer
// service's staff portal. A renter: the booking on rent or next, what they owe, the deposit, what they are waiting on,
// the last notes (and a box to add one), and their full page. An unknown number: Create lead in one tap. The card
// minimizes to a chip (the caller's name and the call's timer); a tap outside the card or Back minimizes it, the cross
// closes the call (hidden in this app). A new call opens by itself. The Call helper is inside each call.
// In the app the read runs every 10 seconds while the app is open and on screen (the website's live topic is a
// browser socket; the app has none here), and at once when a call is placed from the app's phone (REQ-563).
// The closed and minimized calls and the helper's Hide are kept for this run of the app (the website: this browser).
const store = { dismissed: {} as Record<string, number>, minimized: {} as Record<string, number>, helpHidden: false };

export const CallerPopup: ClientComp<{ portal: Portal; quiet?: boolean; topic?: string | null }> = ({ p: { portal, quiet = false }, ctx }) => {
  const act = usePortalAct();
  setVoiceAct(act);
  const top = useOnTop();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const voice = useSyncExternalStore(subscribeVoice, voiceState);
  const [calls, setCalls] = useState<LiveCall[]>([]);
  const [dismissed, setDismissed] = useState(() => (store.dismissed = pruneDismissed(store.dismissed, Date.now())));
  const [minimized, setMinimizedCalls] = useState(() => (store.minimized = pruneDismissed(store.minimized, Date.now())));
  const [help, setHelp] = useState<CallHelp | null>(null);
  const [helpHidden, setHelpHidden] = useState(store.helpHidden);
  const [now, setNow] = useState(0);
  const stopped = useRef(false);
  const askedHelp = useRef(false);
  const load = useCallback(async () => {
    if (stopped.current) return;
    try { setCalls((await phoneRead<CallerLive>('caller_live')).calls); }
    catch (e) { if (e instanceof Error && /Admins, customer service and Fleet|Admins and customer service|Admins and office staff|Sign in|Unknown read/.test(e.message)) stopped.current = true; }
  }, []);
  useEffect(() => (quiet || !top ? undefined : onCallStarted(() => { void load(); })), [load, quiet, top]);
  useEffect(() => {
    if (quiet || !top) return;
    void load();
    const t = setInterval(() => { if (AppState.currentState === 'active') void load(); }, CALLER_POLL_MS);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void load(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [load, quiet, top]);

  const shown = visibleCalls(calls, dismissed);
  const { open, chips } = splitCalls(shown, minimized);
  const any = shown.length > 0;
  // the helper's words are read once, with the first call; without them the pop-up is as before
  useEffect(() => {
    if (!any || askedHelp.current) return;
    askedHelp.current = true;
    phoneRead<CallHelp>('call_helper').then(setHelp).catch(() => { /* no helper: the caller's details still show */ });
  }, [any]);
  // the call's timer, once a second while a call shows
  useEffect(() => {
    if (!any) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [any]);
  const newest = shown[0];
  useAnnounce(top && !quiet && newest ? `${callState(newest)}: ${callerTitle(newest)}` : '');

  const close = (id: string) => setDismissed((d) => (store.dismissed = { ...d, [id]: Date.now() }));
  const minimize = (ids: string[]) => {
    if (!ids.length) return;
    setMinimizedCalls((m) => { const n = { ...m }; for (const id of ids) n[id] = Date.now(); return (store.minimized = n); });
  };
  const reopen = (id: string) => setMinimizedCalls((m) => { const n = { ...m }; delete n[id]; return (store.minimized = n); });
  const toggleHelp = () => setHelpHidden((h) => (store.helpHidden = !h));

  // the phone's call screen covers the page (the website's sits above the pop-up)
  const covered = voice.phase !== 'idle' && !voice.min;
  if (quiet || !top || !any || covered) return null;
  return (
    <>
      {chips.length > 0 ? (
        <View style={[s.chips, { bottom: insets.bottom + space.lg }]} accessibilityLabel="Calls minimized" testID="caller-chips">{chips.map((c) => {
          const timer = now ? callTimer(c, now) : '';
          return (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => reopen(c.id)} testID="caller-chip"
              accessibilityLabel={`Open the call from ${callerTitle(c)}: ${callState(c)}${timer ? `, ${callTimerWords(timer)}` : ''}`}
              style={({ pressed }) => [s.chip, c.live && { borderColor: color.red }, pressed && { backgroundColor: color.field }]}>
              <View style={[s.dot, c.live && { backgroundColor: color.red }]} />
              <Text style={s.chipName} numberOfLines={1} testID="caller-chip-name">{callerTitle(c)}</Text>
              <Text style={s.timer} testID="caller-chip-timer">{timer}</Text>
            </Pressable>);
        })}</View>) : null}
      <Modal visible={open.length > 0} transparent animationType={reduce ? 'none' : 'slide'} onRequestClose={() => minimize(open.map((c) => c.id))} statusBarTranslucent>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' }}>
          {/* a tap outside the card minimizes it (never closes it) */}
          <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Minimize" onPress={() => minimize(open.map((c) => c.id))} />
          <View style={[s.panel, { paddingBottom: insets.bottom + space.md, maxHeight: '88%' }]} accessibilityLabel="Who is calling" testID="caller-popup">
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.md }}>
              {open.map((c) => <CallCard key={c.id} c={c} portal={portal} now={now} help={help} helpHidden={helpHidden} onToggleHelp={toggleHelp} ctx={ctx}
                onClose={() => close(c.id)} onMinimize={() => minimize([c.id])} />)}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
};

function CallCard({ c, portal, now, help, helpHidden, onToggleHelp, onClose, onMinimize, ctx }: {
  c: LiveCall; portal: Portal; now: number; help: CallHelp | null; helpHidden: boolean; onToggleHelp: () => void; onClose: () => void; onMinimize: () => void; ctx: ClientCtx;
}) {
  const r = c.renter;
  const who = callerTitle(c);
  const tools = help && !helpHidden ? <HelperTools help={help} portal={portal} ctx={ctx} /> : null;
  return (
    <Appear><View style={s.card} testID="caller-card">
      <View style={s.head}>
        {/[A-Za-z]/.test(who) ? <Avatar name={who} size={52} /> : <IconTile icon="phone" size={52} />}
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Pill label={callState(c)} tone={c.live ? 'red' : 'grey'} />
            {now > 0 ? <Text style={s.timer} testID="caller-timer">{callTimer(c, now)}</Text> : null}
          </View>
          <Text accessibilityRole="header" style={[type.h3, { fontSize: 22, lineHeight: 27 }]} testID="caller-name">{who}</Text>
          {r?.is_blocked ? <Pill label="Blocked" tone="red" /> : null}
        </View>
        <View style={{ flexDirection: 'row' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Minimize the call from ${who}`} onPress={onMinimize} style={s.tool} testID="caller-minimize"><Ic d={MINIMIZE} box={16} size={16} w={2} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Close the call from ${who}`} onPress={onClose} style={s.tool} testID="caller-close"><Ic d={CROSS} box={16} size={16} w={2} /></Pressable>
        </View>
      </View>
      <Text style={[type.small, { marginTop: -4 }]}>
        <Text style={{ fontFamily: font.semi, color: color.ink }} testID="caller-kind">{c.kind === 'renter' ? (r?.booking ? 'Renter with a booking' : 'Renter') : KIND_WORDS[c.kind]}</Text>
        {` · ${c.display} · ${clockTo(c.at)}`}{c.lane === 'fleet' ? '\nFleet: pickup, return or car on rent' : ''}
      </Text>
      {help ? <HelperGreeting c={c} help={help} hidden={helpHidden} onToggle={onToggleHelp} portal={portal} ctx={ctx} /> : null}
      {r ? <RenterBody c={c} portal={portal} tools={tools} ctx={ctx} /> : c.kind === 'unknown' ? <Unknown c={c} portal={portal} tools={tools} ctx={ctx} /> : tools}
    </View></Appear>
  );
}

/** One thing to know about the caller: its picture, the answer, and under it what it is. */
function Kv({ k, icon, children, testID, onPress, urgent }: { k: string; icon: IconName; children: ReactNode; testID: string; onPress?: () => void; urgent?: boolean }) {
  return (
    <Pressable disabled={!onPress} accessibilityRole={onPress ? 'link' : undefined} onPress={onPress} style={({ pressed }) => [s.kv, pressed && { opacity: 0.6 }]}>
      <IconTile icon={icon} size={36} tone={urgent ? 'red' : 'light'} />
      <View style={{ flex: 1, minWidth: 0 }}><View testID={testID}>{children}</View><Text style={s.k}>{k}</Text></View>
      {onPress ? <Icon name="next" size={16} tint="#C4C4C7" /> : null}
    </Pressable>);
}

function RenterBody({ c, portal, tools, ctx }: { c: LiveCall; portal: Portal; tools: ReactNode; ctx: ClientCtx }) {
  const r = c.renter!;
  const [err, setErr] = useState('');
  const href = renterHref(portal, r.id);
  // staff outside the renter's window open the record from the call (logged, 24 hours)
  const open = async () => {
    if (portal === 'admin') { ctx.open(href); return; }
    try { await phoneDo('caller_open', { call_id: c.id }); ctx.open(href); } catch (x) { setErr(x instanceof Error ? x.message : 'Could not open the record'); }
  };
  return (
    <View style={{ gap: space.md }}>
      <View>
        <Kv k="Booking" icon="car" testID="caller-booking" onPress={r.booking ? () => ctx.open(bookingHref(portal, r.booking!.number)) : undefined}><Text style={s.v}>{bookingWords(r)}</Text></Kv>
        <Kv k="Balance" icon="money" urgent={r.balance.overdue} testID="caller-balance"><Text style={[s.v, r.balance.overdue && { color: color.red }]}>{balanceWords(r.balance)}</Text></Kv>
        <Kv k="Deposit" icon="shield" testID="caller-deposit"><Text style={s.v}>{depositWords(r.deposit)}</Text></Kv>
        <Kv k="Waiting on" icon="clock" testID="caller-requests">{r.requests.length
          ? r.requests.slice(0, 4).map((q, i) => <Text key={i} style={s.v}>{q.label}{q.booking_number ? ` (${q.booking_number})` : ''}</Text>)
          : <Text style={s.v}>Nothing open</Text>}</Kv>
      </View>
      {tools}
      <RenterNotes key={c.id} p={{ renterId: r.id, initial: r.notes, total: r.notes_count, callId: c.id, compact: true }} ctx={ctx} />
      <Button label="Open the renter's page" variant="outline" onPress={() => void open()} testID="caller-open" />
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
    </View>
  );
}

function Unknown({ c, portal, tools, ctx }: { c: LiveCall; portal: Portal; tools: ReactNode; ctx: ClientCtx }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [err, setErr] = useState('');
  const create = async () => {
    setState('busy'); setErr('');
    try { await phoneDo('phone_create_lead', { id: c.thread_id }); setState('done'); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Not created. Try again.'); setState('idle'); }
  };
  return (
    <View style={{ gap: space.md }}>
      <Text style={type.small}>This number is not matched to a renter, owner or lead.</Text>
      {state === 'done'
        ? <Text accessibilityLiveRegion="polite" style={type.small}>Lead created. <Text accessibilityRole="link" style={s.link}
            onPress={() => ctx.open(portal === 'admin' ? '/admin/visitors?view=chat&inbox=phone' : '/staff/visitors?view=chat&inbox=phone')}>Open the conversation</Text></Text>
        : <Button label={state === 'busy' ? 'Creating' : 'Create lead'} busy={state === 'busy'} onPress={() => void create()} testID="caller-create-lead" />}
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
      {tools}
    </View>
  );
}

const s = StyleSheet.create({
  chips: { position: 'absolute', right: space.lg, left: space.lg + TOUCH + space.sm, zIndex: 60, alignItems: 'flex-end', gap: space.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: '100%', minHeight: TOUCH, paddingLeft: space.md, paddingRight: space.lg, borderWidth: 1, borderColor: color.line,
    borderRadius: radius.pill, backgroundColor: color.white, ...shadow, elevation: 8 },
  chipName: { flexShrink: 1, fontFamily: font.semi, fontSize: type.small.fontSize, color: color.ink },
  timer: { fontFamily: font.text, fontSize: type.small.fontSize, color: color.muted, fontVariant: ['tabular-nums'] },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.quiet },
  panel: { backgroundColor: color.white, overflow: 'hidden', borderTopLeftRadius: 24, borderTopRightRadius: 24, width: '100%', maxWidth: 560, alignSelf: 'center', ...shadow, elevation: 12 },
  card: { padding: 16, gap: 14 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  tool: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: TOUCH / 2 },
  kv: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#E3E3E8' },
  k: { fontFamily: font.text, fontSize: 13, lineHeight: 17, color: '#6E6E73' },
  v: { fontFamily: font.semi, fontSize: 16, lineHeight: 21, color: color.ink },
  link: { color: color.ink, textDecorationLine: 'underline', fontFamily: font.semi }
});
