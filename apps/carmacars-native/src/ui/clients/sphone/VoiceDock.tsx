import { useEffect, useState, useSyncExternalStore } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useInTabs } from '@/ui/layout';
import * as Haptics from 'expo-haptics';
import { usePortalAct } from '@/api/portal';
import { useApp } from '@/app-state';
import { color, font, radius, shadow, space, TOUCH, type } from '@/theme';
import { Button, Notice, useReducedMotion } from '@/ui/kit';
import type { ClientComp } from '../types';
import { e164, prettyNumber } from '../../../../../../web/src/features/phone/quo-links.ts';
import { searchDesk, type CardRef, type DeskAdjuster, type DeskInsurer } from '../../../../../../web/src/features/caller/desk.ts';
import { openInsurerCard, useDesk, type Desk } from './desk';
import { Ic, MINIMIZE, useAnnounce, useOnTop } from './parts';
import { answer, audioDevices, chooseSpeaker, decline, dismiss, hangUp, openDialer, placeCall, sendDigit, setMinimized, setVoiceAct, startVoice, subscribeVoice,
  toggleHold, toggleMute, voiceContacts, voicemailScript, voiceState, type AudioDevices, type VoiceContact } from './voice';

// web/src/features/phone/VoiceDock.tsx: the staff phone on every page of the staff and Admin portals. The call screen
// covers the page, as the website's on a phone: the contact's name and number, the timer, round buttons (Mute, Keypad,
// Speaker, Hold) and a red End button; Answer and Decline for an incoming call; a keypad dialer to call any number (the
// round Phone button at the bottom left when there is no call) and the person's contacts. A call shrinks to a bar at the
// top (REQ-638). quiet: viewing as someone else (no phone). The phone itself is ./voice.ts (Twilio Voice, CallKit).
// Not as on the website: the Speaker button picks where the sound plays (phone, speaker, Bluetooth); the phone has no
// separate microphone choice. Hold pauses both voices without the website's hold music.

const KEYS: Array<[string, string]> = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', '']];
const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const initial = (who: string) => (who.replace(/[^A-Za-z]/g, '').charAt(0) || '#').toUpperCase();
export const PHONE = 'M8.2 3.5 5.6 4.2c-1 .3-1.6 1.2-1.5 2.2.8 7.3 6.6 13.1 13.9 13.9 1 .1 2-.5 2.2-1.5l.7-2.6-4-1.8-1.8 1.9a11 11 0 0 1-5.5-5.5l1.9-1.8z';
const MIC = 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3';
const MIC_OFF = 'M4 4l16 16M9 9v3a3 3 0 0 0 5 2.2M15 11V6a3 3 0 0 0-5.8-1M5.5 11.5a6.5 6.5 0 0 0 10.4 5.2M18.5 11.5a6.4 6.4 0 0 1-.6 2.7M12 18v3';
const PAD = 'M6 5h.01M12 5h.01M18 5h.01M6 11h.01M12 11h.01M18 11h.01M6 17h.01M12 17h.01M18 17h.01';
const SPEAKER = 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11';
const HOLD = 'M9 5v14M15 5v14';
const BACK = 'M9 6h11v12H9l-5-6zM12.5 9.5l5 5M17.5 9.5l-5 5';
const tap = () => { if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => undefined); };

/** dialer: the round Phone button that opens the keypad when there is no call (the office portals; not the field app). */
export const VoiceDock: ClientComp<{ quiet?: boolean; dialer?: boolean }> = ({ p: { quiet, dialer }, ctx }) => {
  const act = usePortalAct();
  setVoiceAct(act);
  const top = useOnTop();
  const insets = useSafeAreaInsets();
  const inTabs = useInTabs();
  const reduce = useReducedMotion();
  const st = useSyncExternalStore(subscribeVoice, voiceState);
  const [now, setNow] = useState(() => Date.now());
  // the keypad and the audio choices belong to one call (st.since): the next call starts without them
  const [padFor, setPadFor] = useState<number | null>(null);
  const [audioFor, setAudioFor] = useState<{ at: number; a: AudioDevices } | null>(null);
  const [typed, setTyped] = useState('');
  // REQ-1324: the insurance companies, for the people who work insurance replacements
  const desk = useDesk(top && !quiet && st.phase === 'dialing');
  const tab = st.tab === 'insurance' && desk.at === 'refused' ? 'keypad' : st.tab ?? 'keypad';
  // the renter holds the device on a sign-now page: no Phone button over the initials and signature pads
  const signing = ctx.path.split('?')[0]!.endsWith('/sign-now');
  useEffect(() => { if (!quiet) startVoice(); }, [quiet]);
  useEffect(() => {
    if (st.phase !== 'in_call') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [st.phase]);
  const who = st.who ?? 'A caller';
  const status = st.phase === 'ringing_in' ? 'Incoming call' : st.phase === 'starting' ? 'Starting the call...' : st.phase === 'calling' ? 'Calling from the CarmaCars number...'
    : st.phase === 'in_call' ? (st.held ? 'On hold' : clock(now - (st.since ?? now))) : '';
  useAnnounce(top && !quiet && st.phase !== 'in_call' ? status : '');
  if (quiet || !top) return null;
  if (st.phase === 'idle') {
    if (!dialer || signing) return null;
    return (
      // REQ-1039 (Dec 12): the phone is a slim bar pinned above the tab bar (like a call in progress, REQ-638), never a
      // round button floating over the page's rows; the page leaves room for it (overlay.tsx FloatRoom)
      <View style={[s.launchBar, { paddingBottom: inTabs ? 0 : insets.bottom }]} testID="bottom-bar">
        <Pressable accessibilityRole="button" accessibilityLabel="Phone: call a number" onPress={() => { tap(); setTyped(''); openDialer(); }} testID="voice-launch"
          style={({ pressed }) => [s.launchRow, pressed && { opacity: 0.85 }]}>
          <View style={s.launchDot}><Ic d={PHONE} c={color.white} size={18} /></View>
          <Text style={s.launchText}>Call a number</Text>
          <Text style={s.launchGo} importantForAccessibility="no">Keypad</Text>
        </Pressable>
      </View>
    );
  }
  const pad = st.phase === 'in_call' && padFor === st.since;
  const audio = st.phase === 'in_call' && audioFor && audioFor.at === st.since ? audioFor.a : null;
  const setPad = (on: boolean) => setPadFor(on ? (st.since ?? null) : null);
  const setAudio = (a: AudioDevices | null) => setAudioFor(a && st.since ? { at: st.since, a } : null);
  const number = st.number && st.number !== who ? (st.number.includes('•') ? st.number : prettyNumber(st.number)) : null;
  const dial = () => { const n = e164(typed); if (n) void placeCall({ number: n }); };
  const press = (k: string) => { tap(); if (st.phase === 'dialing') setTyped((t) => (t + k).slice(0, 20)); else sendDigit(k); };
  const keypad = (testId: string) => (
    <View style={s.pad} testID={testId}>{KEYS.map(([k, sub]) => (
      <Pressable key={k} accessibilityRole="button" accessibilityLabel={k === '*' ? 'Star' : k === '#' ? 'Pound' : k} onPress={() => press(k)} style={({ pressed }) => [s.key, pressed && { backgroundColor: color.line }]}>
        <Text style={s.keyN}>{k}</Text><Text style={s.keyS} importantForAccessibility="no">{sub}</Text>
      </Pressable>))}</View>
  );

  // REQ-638: a call (not one still ringing in) shrinks to a bar: the portal and the Call helper stay usable, the call goes on
  if (st.min && (st.phase === 'starting' || st.phase === 'calling' || st.phase === 'in_call')) {
    const mutedNow = !!st.muted && !st.held;
    return (
      <View style={[s.bar, { top: insets.top + space.sm }]} accessibilityLabel="Call in progress" testID="voice-bar">
        <Pressable accessibilityRole="button" accessibilityLabel={`Open the call with ${who}`} onPress={() => setMinimized(false)} style={s.barOpen} testID="voice-expand">
          <View style={s.barDot} /><Text style={s.barWho} numberOfLines={1}>{who}</Text><Text style={s.barSt}>{status}</Text>
        </Pressable>
        {st.phase === 'in_call' ? <Pressable accessibilityRole="button" accessibilityLabel={mutedNow ? 'Unmute' : 'Mute'} accessibilityState={{ selected: mutedNow, disabled: !!st.held }}
          accessibilityHint={st.held ? 'On hold: press Resume to mute again' : undefined} disabled={!!st.held} onPress={toggleMute} testID="voice-bar-mute"
          style={[s.barB, mutedNow && { backgroundColor: color.white }, st.held && { opacity: 0.45 }]}>
          <Ic d={mutedNow ? MIC_OFF : MIC} c={mutedNow ? color.black : color.white} size={20} /></Pressable> : null}
        <Pressable accessibilityRole="button" accessibilityLabel={st.phase === 'starting' ? 'Cancel the call' : 'End call'} onPress={hangUp} testID="voice-bar-end" style={[s.barB, { backgroundColor: color.red }]}>
          <View style={{ transform: [{ rotate: '135deg' }] }}><Ic d={PHONE} c={color.white} size={20} /></View></Pressable>
      </View>
    );
  }

  const canMin = st.phase === 'starting' || st.phase === 'calling' || st.phase === 'in_call';
  const problem = st.phase === 'problem';
  const body = (
    <>
      {st.phase === 'dialing' ? <>
        <View style={s.head}><Pressable accessibilityRole="button" accessibilityLabel="Close the keypad" onPress={dismiss} style={s.x}><Text style={s.xT}>{'×'}</Text></Pressable></View>
        <View style={s.tabs} accessibilityRole="tablist" accessibilityLabel="Call by">
          {(['keypad', 'contacts', ...(desk.at === 'ready' || desk.at === 'failed' || tab === 'insurance' ? ['insurance' as const] : [])] as const).map((t) => (
            <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} onPress={() => openDialer(t)} style={[s.tab, tab === t && s.tabOn]} testID={`voice-tab-${t}`}>
              <Text style={[s.tabT, tab === t && { color: color.ink }]}>{t === 'keypad' ? 'Keypad' : t === 'contacts' ? 'Contacts' : 'Insurance'}</Text></Pressable>))}
        </View>
        {tab === 'contacts' ? <Contacts /> : tab === 'insurance' ? <Insurance desk={desk} /> : <View style={{ gap: space.md }}>
          <TextInput accessibilityLabel="Number to call" accessibilityHint={typed && !e164(typed) ? 'A Canadian or US number, or + and the country code.' : 'They see the CarmaCars number.'}
            style={s.num} keyboardType="phone-pad" autoComplete="off" value={typed} placeholder="Enter a number" placeholderTextColor={color.muted} returnKeyType="go" onSubmitEditing={dial}
            onChangeText={(v) => setTyped(v.replace(/[^0-9+*#()\s.-]/g, '').slice(0, 20))} testID="voice-number" />
          <Text style={[type.small, { textAlign: 'center' }]}>{typed && !e164(typed) ? 'A Canadian or US number, or + and the country code.' : 'They see the CarmaCars number.'}</Text>
          {keypad('voice-keypad')}
          <View style={s.row}>
            <View style={s.spacer} />
            <Pressable accessibilityRole="button" accessibilityLabel="Call" accessibilityState={{ disabled: !e164(typed) }} disabled={!e164(typed)} onPress={dial} testID="voice-call"
              style={[s.round, { backgroundColor: color.ok, opacity: e164(typed) ? 1 : 0.45 }]}><Ic d={PHONE} c={color.white} /></Pressable>
            {typed ? <Pressable accessibilityRole="button" accessibilityLabel="Delete the last digit" onPress={() => setTyped((t) => t.slice(0, -1))} style={[s.round, { backgroundColor: 'transparent' }]}>
              <Ic d={BACK} /></Pressable> : <View style={s.spacer} />}
          </View>
        </View>}
      </> : null}
      {st.phase !== 'dialing' && !problem ? <>
        {canMin ? <View style={s.head}><Pressable accessibilityRole="button" accessibilityLabel="Minimize the call" accessibilityHint="Keep using the portal" onPress={() => setMinimized(true)} style={s.x} testID="voice-minimize">
          <Ic d={MINIMIZE} box={16} size={16} w={2} c={color.muted} /></Pressable></View> : null}
        <View style={s.who}>
          <View style={[s.avatar, s.avatarBig]} importantForAccessibility="no-hide-descendants"><Text style={[s.avatarT, { fontSize: 32 }]}>{initial(who)}</Text></View>
          <Text style={s.name} testID="voice-who">{who}</Text>
          {number ? <Text style={[type.body, { color: color.muted, textAlign: 'center' }]}>{number}</Text> : null}
          <Text style={[type.body, { color: color.muted, textAlign: 'center' }]} accessibilityLiveRegion="polite" testID="voice-status">{status}</Text>
        </View>
        {/* 5521 (REQ-547): on a call you placed, what to say if it goes to voicemail (with your extension) */}
        {st.out && !pad && (st.phase === 'calling' || st.phase === 'in_call') && voicemailScript() ? <Text style={[type.small, { color: color.ink, textAlign: 'center' }]} testID="voice-vm-script">
          <Text style={{ fontFamily: font.semi }}>Voicemail?</Text> Say: {'“'}{voicemailScript()}{'”'}</Text> : null}
        {st.phase === 'in_call' ? (pad ? keypad('voice-dtmf') : <View style={s.ctrls}>
          <Ctl label={st.muted && !st.held ? 'Unmute' : 'Mute'} on={!!st.muted && !st.held} d={st.muted && !st.held ? MIC_OFF : MIC} onPress={toggleMute} disabled={!!st.held} why="Press Resume first" testId="voice-mute" />
          <Ctl label="Keypad" d={PAD} onPress={() => setPad(true)} testId="voice-pad" />
          <Ctl label="Speaker" on={!!audio} d={SPEAKER} onPress={() => { if (audio) setAudio(null); else void audioDevices().then(setAudio); }} testId="voice-audio" />
          <Ctl label={st.held ? 'Resume' : 'Hold'} on={!!st.held} d={HOLD} onPress={toggleHold} testId="voice-hold" />
        </View>) : null}
        {st.phase === 'in_call' && audio && !pad ? <AudioPick a={audio} onChange={() => void audioDevices().then(setAudio)} /> : null}
        <View style={s.row}>
          {st.phase === 'ringing_in' ? <>
            <Round kind="end" label="Decline" onPress={decline} testId="voice-decline" />
            <Round kind="go" label="Answer" onPress={answer} testId="voice-answer" />
          </> : <>
            {pad ? <Pressable accessibilityRole="button" onPress={() => setPad(false)} style={s.link}><Text style={[type.body, { color: color.ink, textDecorationLine: 'underline' }]}>Hide keypad</Text></Pressable> : <View style={s.spacer} />}
            <Round kind="end" label={st.phase === 'starting' ? 'Cancel' : 'End call'} onPress={hangUp} testId="voice-hangup" />
            <View style={s.spacer} />
          </>}
        </View>
      </> : null}
      {problem ? <View testID="voice-problem" style={{ gap: space.md }}>
        <Notice tone="warn">{st.message ?? 'The call did not go through.'}</Notice>
        <View style={s.acts}><Button label="Close" variant="outline" onPress={dismiss} /><Button label="Keypad" onPress={() => { dismiss(); openDialer(); }} /></View>
      </View> : null}
    </>
  );
  // on a phone the call screen covers the page; a problem is a sheet at the bottom
  return (
    <Modal visible transparent={problem} animationType={reduce ? 'none' : 'slide'} onRequestClose={problem || st.phase === 'dialing' ? dismiss : canMin ? () => setMinimized(true) : () => undefined} statusBarTranslucent>
      <View style={problem ? s.problemBack : { flex: 1, backgroundColor: color.white }}>
        <View accessibilityViewIsModal accessibilityLabel="Phone" testID="voice-dock"
          style={problem ? [s.problem, { paddingBottom: insets.bottom + space.xl }] : { flex: 1, paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl, paddingHorizontal: space.xl }}>
          {problem ? body : <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: st.phase === 'dialing' && tab !== 'keypad' ? 'flex-start' : 'space-between', gap: space.lg }} keyboardShouldPersistTaps="handled">{body}</ScrollView>}
        </View>
      </View>
    </Modal>
  );
};

/** The contacts tab: the people called last, or a search by name or number; a tap calls (Sales: by the record, masked). */
function Contacts() {
  const [q, setQ] = useState('');
  const [list, setList] = useState<VoiceContact[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => { void voiceContacts(q).then((r) => { if (live) setList(r); }); }, q ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const short = q.trim().length === 1;
  return (
    <View style={{ gap: space.sm }} testID="voice-contacts">
      <TextInput accessibilityLabel="Find a person" style={s.find} autoComplete="off" autoCorrect={false} value={q} placeholder="Name or number" placeholderTextColor={color.muted}
        onChangeText={(v) => setQ(v.slice(0, 60))} returnKeyType="search" testID="voice-find" />
      <Text style={[type.small, { textAlign: 'center' }]}>{q.trim() ? (short ? 'Type one more letter or digit.' : 'People found') : 'Called last'}</Text>
      {list === undefined ? <Text style={type.small} accessibilityLiveRegion="polite">Loading...</Text>
        : list === null ? <Notice tone="warn">Contacts did not load. Try again in a moment, or use the keypad.</Notice>
        : list.length === 0 ? <Text style={type.small} accessibilityLiveRegion="polite">{q.trim() ? 'Nobody found.' : 'Nobody called yet.'}</Text>
        : <View style={{ gap: 2 }}>{list.map((c) => (
            <Pressable key={`${c.number}|${c.lead ?? ''}|${c.renter ?? ''}`} accessibilityRole="button" accessibilityLabel={`Call ${c.name}`} testID="voice-contact"
              onPress={() => void placeCall({ number: c.number, name: c.name, lead: c.lead, renter: c.renter })} style={({ pressed }) => [s.contact, pressed && { backgroundColor: color.track }]}>
              <View style={s.avatar}><Text style={s.avatarT}>{initial(c.name)}</Text></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]} numberOfLines={1}>{c.name}</Text>
                {c.shown !== c.name ? <Text style={type.small}>{c.shown}</Text> : null}
              </View>
              <View style={s.go}><Ic d={PHONE} c={color.white} size={18} /></View>
            </Pressable>))}</View>}
    </View>
  );
}

/** The Insurance tab (REQ-1324): companies with open claims first, then the rest. An adjuster shows under a company with open
 *  claims, or when the search finds them. Call opens the claims card with the call; Claims opens it with no call, for a call on any other phone. */
function Insurance({ desk }: { desk: Desk }) {
  const { me } = useApp();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const by = me?.user.id ?? '';
  const found = searchDesk(desk.list, q);
  const claims = async (ref: CardRef) => {
    setBusy(ref.adjuster_id ?? ref.insurer_id); setErr(null);
    try { await openInsurerCard(ref, by); dismiss(); } catch (e) { setErr(e instanceof Error ? e.message : 'The claims did not open. Try again.'); }
    setBusy(null);
  };
  const row = (i: DeskInsurer, a?: DeskAdjuster) => {
    const x = a ?? i;
    const ref: CardRef = { insurer_id: i.id, adjuster_id: a?.id ?? null };
    const name = a ? `${a.name} (${i.name})` : i.name;
    const open = x.open_claims ? `${x.open_claims} open claim${x.open_claims === 1 ? '' : 's'}` : '';
    return (
      <View key={x.id} style={[s.contact, !!a && { paddingLeft: space.xl }]} testID={a ? 'voice-adjuster' : 'voice-insurer'}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.body, { color: color.ink }, !a && { fontFamily: font.semi }]} numberOfLines={2}>{x.name}</Text>
          <Text style={type.small}>{[open, x.shown ?? 'No number saved'].filter(Boolean).join(' · ')}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Claims of ${name}`} accessibilityState={{ busy: busy === x.id, disabled: !!busy }} disabled={!!busy} onPress={() => void claims(ref)} style={s.claims} testID="voice-claims">
          <Text style={[type.small, { color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline' }]}>{busy === x.id ? 'Opening' : 'Claims'}</Text></Pressable>
        {x.phone ? <Pressable accessibilityRole="button" accessibilityLabel={`Call ${name}`} hitSlop={6} style={s.go} testID="voice-insurer-call"
          onPress={() => { void placeCall({ number: x.phone!, name }); void openInsurerCard(ref, by).catch(() => undefined); }}><Ic d={PHONE} c={color.white} size={18} /></Pressable> : <View style={{ width: 36 }} />}
      </View>
    );
  };
  return (
    <View style={{ gap: space.sm }} testID="voice-insurance">
      <TextInput accessibilityLabel="Find an insurance company or adjuster" style={s.find} autoComplete="off" autoCorrect={false} value={q} placeholder="Company, adjuster or number" placeholderTextColor={color.muted}
        onChangeText={(v) => setQ(v.slice(0, 60))} returnKeyType="search" testID="voice-insurance-find" />
      {err ? <Notice tone="warn">{err}</Notice> : null}
      {desk.at === 'loading' ? <Text style={type.small} accessibilityLiveRegion="polite">Loading...</Text> : desk.at === 'failed' ? <><Notice tone="warn">The companies did not load.</Notice><Button label="Try again" variant="outline" onPress={desk.reload} /></>
        : !found.length ? <Text style={type.small} accessibilityLiveRegion="polite">No company found.</Text>
        : [{ title: 'Open claims', list: found.filter((i) => i.open_claims) }, { title: 'Other companies', list: found.filter((i) => !i.open_claims) }].map((g) => (g.list.length ? <View key={g.title}>
            <Text accessibilityRole="header" style={type.label}>{g.title}</Text>
            {g.list.flatMap((i) => [row(i), ...(i.open_claims || q.trim() ? i.adjusters.map((a) => row(i, a)) : [])])}</View> : null))}
    </View>
  );
}

/** Insurance replacements, page head: the phone on its Insurance tab. */
export const CallInsurerButton: ClientComp = () => <Button label="Call an insurer" variant="outline" size="sm" onPress={() => openDialer('insurance')} testID="call-insurer" />;

function Ctl({ label, d, onPress, on, disabled, why, testId }: { label: string; d: string; onPress: () => void; on?: boolean; disabled?: boolean; why?: string; testId: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!on, disabled: !!disabled }} accessibilityHint={disabled ? why : undefined}
      disabled={disabled} onPress={() => { tap(); onPress(); }} style={[s.ctl, disabled && { opacity: 0.45 }]} testID={testId}>
      <View style={[s.ctlB, on && { backgroundColor: color.black }]}><Ic d={d} c={on ? color.white : color.ink} /></View>
      <Text style={s.ctlT} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function Round({ kind, label, onPress, testId }: { kind: 'go' | 'end'; label: string; onPress: () => void; testId: string }) {
  return (
    <View style={{ alignItems: 'center', gap: space.xs, flex: 1 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { tap(); onPress(); }} testID={testId}
        style={({ pressed }) => [s.round, { backgroundColor: kind === 'go' ? color.ok : pressed ? color.redPressed : color.red }]}>
        <View style={kind === 'end' ? { transform: [{ rotate: '135deg' }] } : undefined}><Ic d={PHONE} c={color.white} /></View>
      </Pressable>
      <Text style={s.ctlT} importantForAccessibility="no">{label}</Text>
    </View>
  );
}

/** Where the call sound plays: the phone, its speaker or a headset. */
function AudioPick({ a, onChange }: { a: AudioDevices; onChange: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const pick = async (id: string) => { setErr((await chooseSpeaker(a, id)) ? null : 'That device could not be used. Choose another.'); onChange(); };
  return (
    <View style={{ gap: space.sm }} testID="voice-audio-pick">
      {a.outputs.length > 0 ? <>
        <Text style={type.label}>Speaker</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" testID="voice-speaker">{a.outputs.map((o) => (
          <Pressable key={o.id} accessibilityRole="radio" accessibilityState={{ checked: a.output === o.id }} onPress={() => void pick(o.id)}
            style={[s.chip, a.output === o.id && { backgroundColor: color.black, borderColor: color.black }]}>
            <Text style={[type.small, { color: a.output === o.id ? color.white : color.ink, fontFamily: font.semi }]} numberOfLines={1}>{o.label}</Text></Pressable>))}</View>
      </> : <Text style={type.small}>Use the phone&apos;s volume buttons or connect a headset.</Text>}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
}

const s = StyleSheet.create({
  launchBar: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 60, backgroundColor: color.black, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.body },
  launchRow: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg },
  launchDot: { width: 30, height: 30, borderRadius: 15, backgroundColor: color.ok, alignItems: 'center', justifyContent: 'center' },
  launchText: { flex: 1, color: color.white, fontFamily: font.semi, fontSize: 15 },
  launchGo: { color: color.quiet, fontFamily: font.text, fontSize: 13 },
  bar: { position: 'absolute', left: space.sm, right: space.sm, zIndex: 61, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs, paddingHorizontal: space.md,
    borderRadius: radius.pill, backgroundColor: color.black, ...shadow, elevation: 8 },
  barOpen: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TOUCH },
  barDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.ok },
  barWho: { flexShrink: 1, fontFamily: font.display, color: color.white, fontSize: type.body.fontSize },
  barSt: { color: color.quiet, fontFamily: font.text, fontSize: type.small.fontSize, fontVariant: ['tabular-nums'] },
  barB: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: color.body, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', justifyContent: 'flex-end' },
  x: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  xT: { fontSize: 28, lineHeight: 30, color: color.muted, fontFamily: font.text },
  tabs: { flexDirection: 'row', gap: space.xs, padding: space.xs, borderRadius: radius.pill, backgroundColor: color.track },
  tab: { flex: 1, minHeight: TOUCH, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: color.white, ...shadow },
  tabT: { fontFamily: font.semi, color: color.muted, fontSize: type.body.fontSize },
  num: { borderBottomWidth: 1, borderColor: color.line, textAlign: 'center', fontSize: 28, fontFamily: font.text, color: color.ink, paddingVertical: space.sm, fontVariant: ['tabular-nums'] },
  find: { borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, minHeight: TOUCH, paddingHorizontal: space.md, fontSize: 16, fontFamily: font.text, color: color.ink, backgroundColor: color.field },
  pad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: space.xl, rowGap: space.md, alignSelf: 'center', maxWidth: 3 * 72 + 2 * 24 + 4 },
  key: { width: 72, height: 72, borderRadius: 36, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' },
  keyN: { fontFamily: font.medium, fontSize: 28, lineHeight: 32, color: color.ink },
  keyS: { fontFamily: font.semi, fontSize: 10, letterSpacing: 1.2, color: color.muted, minHeight: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  spacer: { flex: 1 },
  round: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  who: { alignItems: 'center', gap: space.xs, paddingTop: space.xxl },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' },
  avatarBig: { width: 88, height: 88, borderRadius: 44, marginBottom: space.xs },
  avatarT: { fontFamily: font.display, fontSize: 16, color: color.ink },
  name: { fontFamily: font.display, fontSize: 26, lineHeight: 32, color: color.ink, textAlign: 'center' },
  ctrls: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  ctl: { flex: 1, alignItems: 'center', gap: space.xs, minHeight: TOUCH },
  ctlB: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' },
  ctlT: { fontFamily: font.medium, fontSize: type.small.fontSize, color: color.ink },
  link: { flex: 1, minHeight: TOUCH, justifyContent: 'center', alignItems: 'center' },
  contact: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.sm, borderRadius: radius.md },
  go: { width: 36, height: 36, borderRadius: 18, backgroundColor: color.ok, alignItems: 'center', justifyContent: 'center' },
  claims: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.xs },
  chip: { minHeight: TOUCH, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, justifyContent: 'center', maxWidth: '100%' },
  acts: { flexDirection: 'row', gap: space.sm, justifyContent: 'flex-end', flexWrap: 'wrap' },
  problemBack: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  problem: { backgroundColor: color.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.xl }
});
