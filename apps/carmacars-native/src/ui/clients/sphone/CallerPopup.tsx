import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { Alert, AppState, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { useRoute } from 'expo-router';
import { Modal } from '@/ui/modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePortalAct } from '@/api/portal';
import { useApp } from '@/app-state';
import { TOUCH, color, font, radius, shadow, space, textSize, type } from '@/theme';
import { Appear, Button, useReducedMotion } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { RenterNotes } from '../leads/RenterNotes';
import { clockTo } from '../../../../../../web/src/lib/clock.ts';
import {
  CALLER_POLL_MS, KIND_WORDS, balanceWords, bookingHref, bookingWords, callState, callTimer, callTimerWords, callerTitle, depositWords, renterHref,
  splitCalls, visibleCalls, type CallHelp, type CallerLive, type LiveCall, type Portal
} from '../../../../../../web/src/features/caller/model.ts';
import { cardFromParam, isHand } from '../../../../../../web/src/features/caller/desk.ts';
import { Avatar, IconTile, Pill } from '@/ui/look';
import { HelperGreeting, HelperTools } from './CallHelper';
import { openInsurerCard, popupState, setPopup, subscribePopup } from './desk';
import { InsuranceCaller, InsurerBody } from './InsurerCall';
import { CROSS, Ic, Kv, link, MINIMIZE, useAnnounce, useOnTop } from './parts';
import { onCallStarted, phoneDo, phoneRead, setVoiceAct, subscribeVoice, voiceState } from './voice';

// web/src/features/caller/CallerPopup.tsx: who is calling (0800), on every page of the Admin portal and of customer
// service's staff portal. A renter: the booking on rent or next, what they owe, the deposit, what they are waiting on,
// the last notes (and a box to add one), and their full page. An unknown number: Create lead in one tap. The card
// minimizes to a chip (the caller's name and the call's timer); a tap outside the card or Back minimizes it, the cross
// closes the call (hidden in this app). A new call opens by itself. The Call helper is inside each call.
// In the app the read runs every 10 seconds while the app is open and on screen (the website's live topic is a
// browser socket; the app has none here), and at once when a call is placed from the app's phone (REQ-563).
// An insurance company: its active claims with a note box on each (InsurerCall.tsx, REQ-1325). The same card opens by hand,
// with no call behind it, from the phone's Insurance tab and from the "On the phone with" alert (?insurer_call= on the page
// the alert opens, REQ-1328); a call with that company takes its place. A link in a card minimizes it, so the page shows.
// The closed and minimized calls and the helper's Hide are kept for this run of the app (./desk.ts).

/** The alert links already opened (the screen and the link): coming back to that screen does not open the card again. */
const linked = new Set<string>();
/** The time iOS needs to put one full-screen sheet away before it shows another. */
const SHEET_MS = 400;
/** The heading and the state of a card: a card opened by hand is not a call. */
const stateWords = (c: LiveCall) => (isHand(c) ? 'Claims' : callState(c));
const callWords = (c: LiveCall) => (isHand(c) ? `the claims of ${callerTitle(c)}` : `the call from ${callerTitle(c)}`);

export const CallerPopup: ClientComp<{ portal: Portal; quiet?: boolean; topic?: string | null }> = ({ p: { portal, quiet = false }, ctx }) => {
  const act = usePortalAct();
  setVoiceAct(act);
  const top = useOnTop();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const voice = useSyncExternalStore(subscribeVoice, voiceState);
  const [calls, setCalls] = useState<LiveCall[]>([]);
  const { dismissed, minimized, helpHidden, hand } = useSyncExternalStore(subscribePopup, popupState);
  const { me, locked } = useApp();
  const user = me?.user.id ?? '';
  const route = useRoute();
  const [help, setHelp] = useState<CallHelp | null>(null);
  const [now, setNow] = useState(0);
  const stopped = useRef(false);
  const askedHelp = useRef(false);
  const load = useCallback(async () => {
    if (stopped.current) return;
    try { setCalls((await phoneRead<CallerLive>('caller_live')).calls); }
    catch (e) { if (e instanceof Error && /Admins, customer service and Fleet|Admins and customer service|Admins and office staff|Sign in|Unknown read|Finish your onboarding/.test(e.message)) stopped.current = true; }
  }, []);
  useEffect(() => (quiet || !top ? undefined : onCallStarted(() => { void load(); })), [load, quiet, top]);
  useEffect(() => {
    if (quiet || !top) return;
    void load();
    const t = setInterval(() => { if (AppState.currentState === 'active') void load(); }, CALLER_POLL_MS);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void load(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [load, quiet, top]);

  // REQ-1328: the alert's page opens the claims card, once for each time the alert is opened
  const param = new URLSearchParams(ctx.path.split('?')[1] ?? '').get('insurer_call');
  useEffect(() => {
    const ref = quiet || !top || !user ? null : cardFromParam(param);
    const key = `${route.key} ${param}`;
    if (!ref || linked.has(key)) return;
    linked.add(key);
    openInsurerCard(ref, user).catch((e: unknown) => { linked.delete(key); Alert.alert('The claims did not open', e instanceof Error ? e.message : 'Try again in a moment.'); });
  }, [param, quiet, top, user, route.key]);

  const visible = visibleCalls(calls, dismissed);
  const byHand = hand && hand.by === user ? hand.call : null;
  // a call with the same company takes the place of the card opened by hand (an ended one, only with the same adjuster)
  const same = byHand ? visible.find((c) => c.insurer?.insurer.id === byHand.insurer?.insurer.id
    && (c.live || !byHand.insurer?.adjuster || c.insurer?.adjuster?.id === byHand.insurer.adjuster.id)) : undefined;
  useEffect(() => {
    if (!byHand || !same) return;
    const m = { ...popupState().minimized };
    if (byHand.id in m) m[same.id] = Date.now(); else delete m[same.id];
    delete m[byHand.id];
    setPopup({ hand: null, minimized: m });
  }, [byHand, same]);
  const shown = byHand && !same ? [byHand, ...visible] : visible;
  const { open, chips } = splitCalls(shown, minimized);
  const any = visible.length > 0;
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
  useAnnounce(top && !quiet && !locked && newest ? `${stateWords(newest)}: ${callerTitle(newest)}` : '');

  const close = (c: LiveCall) => setPopup(isHand(c) ? { hand: null } : { dismissed: { ...dismissed, [c.id]: Date.now() } });
  const minimize = (ids: string[]) => { if (ids.length) setPopup({ minimized: { ...minimized, ...Object.fromEntries(ids.map((id) => [id, Date.now()])) } }); };
  const reopen = (id: string) => { const m = { ...minimized }; delete m[id]; setPopup({ minimized: m }); };
  const toggleHelp = () => setPopup({ helpHidden: !helpHidden });

  // the phone's own screens cover the page (the website's sits above the pop-up): the keypad, a ringing call, a problem, a call
  // not made small; the card waits until that sheet is away
  const covered = locked || (voice.phase !== 'idle' && !(voice.min && ['starting', 'calling', 'in_call'].includes(voice.phase)));
  const [clear, setClear] = useState(!covered);
  useEffect(() => {
    const t = setTimeout(() => setClear(!covered), covered ? 0 : SHEET_MS);
    return () => clearTimeout(t);
  }, [covered]);

  // the text box being written in stays above the keyboard: the card is scrolled to it, and on Android, where a sheet is not told
  // about the keyboard, the card moves to the top half of the screen meanwhile
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const inner = useRef<ComponentRef<typeof View>>(null);
  const [typing, setTyping] = useState(false);
  const onFocus = () => {
    setTyping(true);
    setTimeout(() => {
      const box = TextInput.State.currentlyFocusedInput();
      if (box && inner.current) box.measureLayout(inner.current, (_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - TOUCH), animated: !reduce }), () => undefined);
    }, SHEET_MS);
  };
  const raised = Platform.OS === 'android' && typing;
  if (quiet || !top || !shown.length || covered || !clear) return null;
  const cardCtx: ClientCtx = { ...ctx, open: (href) => { minimize(open.map((c) => c.id)); ctx.open(href); } };
  return (
    <>
      {chips.length > 0 ? (
        <View style={[s.chips, { bottom: insets.bottom + space.lg }]} accessibilityLabel="Calls minimized" testID="caller-chips">{chips.map((c) => {
          const timer = now && !isHand(c) ? callTimer(c, now) : '';
          return (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => reopen(c.id)} testID="caller-chip"
              accessibilityLabel={`Open ${callWords(c)}${isHand(c) ? '' : `: ${callState(c)}`}${timer ? `, ${callTimerWords(timer)}` : ''}`}
              style={({ pressed }) => [s.chip, c.live && { borderColor: color.red }, pressed && { backgroundColor: color.field }]}>
              <View style={[s.dot, c.live && { backgroundColor: color.red }]} />
              <Text style={s.chipName} numberOfLines={1} testID="caller-chip-name">{callerTitle(c)}</Text>
              <Text style={s.timer} testID="caller-chip-timer">{isHand(c) ? 'Claims' : timer}</Text>
            </Pressable>);
        })}</View>) : null}
      <Modal visible={open.length > 0} transparent animationType={reduce ? 'none' : 'slide'} onRequestClose={() => minimize(open.map((c) => c.id))} statusBarTranslucent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: raised ? 'flex-start' : 'flex-end', paddingTop: raised ? insets.top : 0 }}>
          {/* a tap outside the card minimizes it (never closes it) */}
          <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Minimize" onPress={() => minimize(open.map((c) => c.id))} />
          <View style={[s.panel, { paddingBottom: insets.bottom + space.md, maxHeight: raised ? '50%' : '88%' }]} accessibilityLabel="Who is calling" testID="caller-popup"
            onFocus={onFocus} onBlur={() => setTyping(false)}>
            <ScrollView ref={scroll} keyboardShouldPersistTaps="handled"><View ref={inner} collapsable={false} style={{ gap: space.md }}>
              {/* one card for a company while its call takes the place of the card opened by hand: a note being written goes on */}
              {open.map((c, i) => <CallCard key={c.insurer && open.findIndex((x) => x.insurer?.insurer.id === c.insurer?.insurer.id) === i ? c.insurer.insurer.id : c.id}
                c={c} portal={portal} now={now} help={help} helpHidden={helpHidden} onToggleHelp={toggleHelp} ctx={cardCtx}
                onClose={() => close(c)} onMinimize={() => minimize([c.id])} onChanged={() => void load()}
                onRefresh={user && isHand(c) && c.insurer ? () => void openInsurerCard({ insurer_id: c.insurer!.insurer.id, adjuster_id: c.insurer!.adjuster?.id ?? null }, user).catch((e: unknown) => Alert.alert('The claims did not open', e instanceof Error ? e.message : 'Try again in a moment.')) : undefined} />)}
            </View></ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
};

function CallCard({ c, portal, now, help, helpHidden, onToggleHelp, onClose, onMinimize, onChanged, onRefresh, ctx }: {
  c: LiveCall; portal: Portal; now: number; help: CallHelp | null; helpHidden: boolean; onToggleHelp: () => void; onClose: () => void; onMinimize: () => void; onChanged: () => void; onRefresh?: () => void; ctx: ClientCtx;
}) {
  const r = c.renter;
  const who = callerTitle(c);
  const hand = isHand(c);
  // an insurer's card is its claims, on a call or opened by hand: the greeting and the topics are for renters
  const helped = !hand && c.kind !== 'insurer';
  const tools = help && helped && !helpHidden ? <HelperTools help={help} portal={portal} ctx={ctx} /> : null;
  return (
    <Appear><View style={s.card} testID="caller-card">
      <View style={s.head}>
        {/[A-Za-z]/.test(who) ? <Avatar name={who} size={52} /> : <IconTile icon="phone" size={52} />}
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Pill label={stateWords(c)} tone={c.live ? 'red' : 'grey'} />
            {now > 0 && !hand ? <Text style={s.timer} testID="caller-timer">{callTimer(c, now)}</Text> : null}
          </View>
          <Text accessibilityRole="header" style={[type.h3, { fontSize: textSize.d3, lineHeight: 27 }]} testID="caller-name">{who}</Text>
          {r?.is_blocked ? <Pill label="Blocked" tone="red" /> : null}
        </View>
        <View style={{ flexDirection: 'row' }}>
          {onRefresh ? <Pressable accessibilityRole="button" accessibilityLabel={`Refresh the claims of ${who}`} onPress={onRefresh} style={s.tool} testID="caller-refresh"><Ic d="M13 8a5 5 0 1 1-1.5-3.6M13 2v3h-3" box={16} size={16} w={2} /></Pressable> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={`Minimize ${callWords(c)}`} onPress={onMinimize} style={s.tool} testID="caller-minimize"><Ic d={MINIMIZE} box={16} size={16} w={2} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Close ${callWords(c)}`} onPress={onClose} style={s.tool} testID="caller-close"><Ic d={CROSS} box={16} size={16} w={2} /></Pressable>
        </View>
      </View>
      <Text style={[type.small, { marginTop: -4 }]}>
        <Text style={{ fontFamily: font.semi, color: color.ink }} testID="caller-kind">{c.kind === 'renter' ? (r?.booking ? 'Renter with a booking' : 'Renter') : KIND_WORDS[c.kind]}</Text>
        {hand ? ` · ${c.display}` : ` · ${c.display} · ${clockTo(c.at)}`}{c.lane === 'fleet' ? '\nFleet: pickup, return or car on rent' : ''}
      </Text>
      {help && helped ? <HelperGreeting c={c} help={help} hidden={helpHidden} onToggle={onToggleHelp} portal={portal} ctx={ctx} /> : null}
      {r ? <RenterBody c={c} portal={portal} tools={tools} ctx={ctx} /> : c.kind === 'insurer' && c.insurer ? <InsurerBody c={c} portal={portal} ctx={ctx} />
        : c.kind === 'unknown' ? <Unknown c={c} portal={portal} tools={tools} onChanged={onChanged} ctx={ctx} /> : tools}
    </View></Appear>
  );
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

function Unknown({ c, portal, tools, onChanged, ctx }: { c: LiveCall; portal: Portal; tools: ReactNode; onChanged: () => void; ctx: ClientCtx }) {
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
        ? <Text accessibilityLiveRegion="polite" style={type.small}>Lead created. <Text accessibilityRole="link" style={link}
            onPress={() => ctx.open(portal === 'admin' ? '/admin/visitors?view=chat&inbox=phone' : '/staff/visitors?view=chat&inbox=phone')}>Open the conversation</Text></Text>
        : <Button label={state === 'busy' ? 'Creating' : 'Create lead'} busy={state === 'busy'} onPress={() => void create()} testID="caller-create-lead" />}
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
      {c.thread_id && state === 'idle' ? <InsuranceCaller threadId={c.thread_id} onSaved={onChanged} /> : null}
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
  panel: { backgroundColor: color.white, overflow: 'hidden', borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, width: '100%', maxWidth: 560, alignSelf: 'center', ...shadow, elevation: 12 },
  card: { padding: 16, gap: 14 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  tool: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: TOUCH / 2 },
  v: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink }
});
