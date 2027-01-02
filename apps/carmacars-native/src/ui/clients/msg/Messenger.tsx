// Mirrors web/src/features/messenger/Messenger.tsx (Messenger): Messages (REQ-982, REQ-983) for staff, the renter and the
// owner. The same list, thread, reply-by and tick rules (web/src/features/messenger/model.ts through @/shared), the same
// reads and actions (mobile routes msg.read and msg.do run server/messenger.ts). On a phone the list, and a chat opens
// over the whole screen with a back button; on a tablet the list stands beside the chat. Photos from the camera or the library, PDFs
// and voice notes; staff also pin, mute, search, filters, staff-only notes, hand over, quick replies and the details.
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AtEdges } from '@/ui/safe';
import { InnerScroll, Modal, useNewest, usePullHold } from '@/ui/modal';
import * as DocumentPicker from 'expo-document-picker';
import * as WebBrowser from 'expo-web-browser';
import { Image } from 'expo-image';
import { createAudioPlayer, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { useApp } from '@/app-state';
import { Msg } from '@/shared';
import { takePhoto, photoProblem } from '@/native';
import { randomUUID } from 'expo-crypto';
import { finishWhenSent, NOT_KEPT, queueFile, useQueue } from '@/photo-queue';
import type { FileMessages } from '@/logic/photo-finish';
import { pickPhotos } from '../common/pick';
import { TOUCH, color, font, radius, space, textSize, type } from '@/theme';
import { Button, Check, Field, Notice, Small, useReducedMotion } from '@/ui/kit';
import { useInTabs, useLayout, useWindow } from '@/ui/layout';
import type { CarPic } from '../../../../../../web/src/features/phone/Phone.tsx';
import { BubbleBox, ChatBar, DayLine, GREY, HAIR, OUT, PAGE, RoundButton, said, SysLine, Typing, Under } from '@/ui/chat';
import { FadeRow, FocusItem } from '@/ui/fade-row';
import { Icon, type IconName } from '@/ui/icons';
import { ListGroup, ListRow } from '@/ui/list';
import { Avatar, CarStage, IconTile, Nothing, Pill, RAISED, carHeight, picOf } from '@/ui/look';
import { Sheet as Drawer } from '../common/parts';
import type { ClientComp } from '../types';
import { usePoll } from '../ops/_kit';
import { useBarAct, useBarSearch } from '@/ui/head';
import { SYSTEM_BAR } from '@/ui/system-bar';

type Side = Msg.Side;
type P = { side: Side; base?: string; initialKey?: string | null; initialQ?: string; initialNew?: boolean; field?: boolean };

/** The mobile routes as the website's msgRead / msgDo / msgUpload (they throw the server's sentence). */
function useMsg() {
  const { api } = useApp();
  return {
    read: async <T,>(side: Side, what: string, p: Record<string, unknown> = {}): Promise<T> => {
      const r = await api.call('msg.read', { body: { side, what, p } } as never);
      if (!r.ok) throw new Error(r.message);
      return r.data as T;
    },
    act: async <T = { ok: boolean },>(side: Side, action: string, p: Record<string, unknown> = {}): Promise<T> => {
      const r = await api.call('msg.do', { body: { side, action, p } } as never);
      if (!r.ok) throw new Error(r.message);
      return r.data as T;
    },
    fileUrl: async (side: Side, key: string, id: string): Promise<string> => {
      const r = await api.call('msg.fileUrl', { body: { side, key, id } } as never);
      if (!r.ok) throw new Error(r.message);
      return (r.data as { url: string }).url;
    }
  };
}
const words = (e: unknown, f: string) => (e instanceof Error ? e.message : f);

/** What a conversation keeps while it moves between the phone's full screen and the tablet's pane (a phone folded or
 *  opened): its messages, the words being written and how they go out (REQ-1323). */
type Keep = { t?: Msg.Thread; text?: string; note?: boolean; choice?: Msg.ReplyBy | null };

/** The height left for a conversation that stands in the page: from its own top down to the tab bar. */
function useFill(under: number) {
  const { height } = useLayout();
  const inTabs = useInTabs();
  const insets = useSafeAreaInsets();
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [top, setTop] = useState<{ at: number; h: number } | null>(null);
  const look = (again: boolean) => ref.current?.measureInWindow((_x, y) => { if (y > 0) setTop((o) => (o && o.h === height && !again ? o : { at: y, h: height })); });
  const onLayout = () => look(false);
  // a phone that is opened moves the page once more after its first drawing: the message box then stood half below the screen (iPhone Duo)
  const lookRef = useRef(look); lookRef.current = look;
  useEffect(() => { const t = setTimeout(() => lookRef.current(true), 900); return () => clearTimeout(t); }, [height]);
  return { ref, onLayout, height: Math.max(380, height - (top?.at ?? 160) - insets.bottom - (inTabs ? 50 : 0) - under) };
}

export const Messenger: ClientComp<P> = ({ p, ctx }) => {
  const m = useMsg();
  const { tablet, gutter } = useLayout();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const side = p.side;
  const [rows, setRows] = useState<Msg.Row[] | null>(null);
  const [list, setList] = useState<Msg.List | null>(null);
  const [key, setKey] = useState<string | null>(side === 'owner' ? 'owner' : p.initialKey ?? null);
  const [q, setQ] = useState(p.initialQ ?? '');
  const [filter, setFilter] = useState<Msg.Filter>('all');
  const [err, setErr] = useState('');
  const [texts, setTexts] = useState<boolean | null>(null);
  const [newChat, setNewChat] = useState(!!p.initialNew && side === 'staff');
  const [now, setNow] = useState(() => Date.now());
  const [cars, setCars] = useState<Pics>({});
  const kept = useRef<Record<string, Keep>>({});
  const fill = useFill(side === 'staff' ? 64 : 12);

  const load = useCallback(async () => {
    try {
      if (side === 'staff') { const l = await m.read<Msg.List>('staff', 'list', { q: q.trim() || undefined, filter }); setList(l); setRows(l.rows); }
      else if (side === 'renter') { const l = await m.read<{ rows: Msg.CustomerRow[]; texts_stopped: boolean }>('renter', 'list'); setTexts(!l.texts_stopped); setRows(Msg.customerRows(l.rows)); }
      else setRows([]);
      setErr(''); setNow(Date.now());
    } catch (e) { setErr(words(e, 'Could not load')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, q, filter]);
  useEffect(() => { void load(); }, [load]);
  usePoll(() => void load(), 5000);
  // the renter's cars, read once: each booking stands beside its own car
  const many = side === 'renter' ? rows?.length ?? 0 : 0;
  useEffect(() => { if (many) void m.read<Pics>('renter', 'pics').then(setCars, () => undefined); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [many]);

  const sorted = Msg.sortRows(rows ?? [], filter, now);
  const sel = sorted.find((r) => r.convo === key) ?? null;
  const two = tablet && side !== 'owner';
  const bare = side === 'renter' && !q && rows !== null && !rows.length;

  useBarSearch(SYSTEM_BAR && side !== 'owner' && !bare ? { placeholder: side === 'staff' ? 'Name, booking or car' : 'Search bookings', value: q, onChange: setQ } : null);
  useBarAct('compose', side === 'staff' ? { label: 'New message', onPress: () => setNewChat(true) } : null);

  const listView = (
    <View testID="msg-list" style={{ gap: 12 }}>
      {/* the search is the bar's own field on an iPhone, and New is a button of the bar */}
      {bare || SYSTEM_BAR ? null : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={s.search}>
          <Icon name="search" size={19} tint={color.mark} />
          <TextInput value={q} onChangeText={setQ} accessibilityLabel="Search messages" placeholder={side === 'staff' ? 'Name, booking or car' : 'Search bookings'} placeholderTextColor={color.mark} autoCorrect={false} returnKeyType="search" style={s.searchT} testID="msg-search" />
          {q ? <Pressable accessibilityRole="button" accessibilityLabel="Clear the search" onPress={() => setQ('')} hitSlop={12}><Icon name="close" size={16} tint={color.mark} /></Pressable> : null}
        </View>
      </View>}
      {/* the texts switch stands over the list, as on the website */}
      {side === 'renter' && texts !== null ? <ListGroup><ListRow icon="phoneApp" label={`Texts from CarmaCars ${texts ? 'on' : 'stopped'}`} on={texts} testID="msg-texts"
        onToggle={(on) => { setTexts(on); void m.act('renter', 'stop_texts', { on: !on }).catch(() => setTexts(!on)); }} /></ListGroup> : null}
      {side === 'staff' ? <FadeRow contentContainerStyle={{ gap: 8, paddingRight: 20 }}>{Msg.FILTERS.map(([f, label]) => (
        <FocusItem key={f} on={filter === f}><Pressable accessibilityRole="button" accessibilityState={{ selected: filter === f }} onPress={() => setFilter(f)} testID={`msg-filter-${f}`} hitSlop={{ top: 5, bottom: 5 }}
          style={[s.filter, filter === f && { backgroundColor: OUT }]}><Text style={[s.filterT, filter === f && { color: color.white }]}>{label}</Text></Pressable></FocusItem>))}</FadeRow> : null}
      {err ? <View style={{ gap: space.sm }}><Notice tone="bad">{err}</Notice><Button label="Try again" variant="outline" onPress={() => void load()} testID="msg-retry" /></View> : null}
      {rows === null ? (err ? null : <Waiting />) : !sorted.length
        ? <View testID="msg-empty"><Nothing icon={q ? 'search' : 'chat'} title={q ? 'Nothing matches that search.' : side === 'renter' ? 'No messages yet.' : 'No conversations here yet.'} body={!q && side === 'renter' ? 'Messages about your bookings appear here.' : undefined} /></View>
        : <View style={[RAISED, { overflow: 'hidden' }]}>{sorted.map((r, i) => <RowItem key={r.convo} r={r} first={!i} on={two && r.convo === key} now={now} pic={side === 'renter' ? cars[r.convo] ?? null : undefined} onOpen={() => setKey(r.convo)} />)}</View>}
    </View>
  );
  const chat = key ? <Chat key={key} keep={(kept.current[key] ??= {})} side={side} convo={key} row={sel} base={p.base ?? ''} field={!!p.field} pic={cars[key] ?? null}
    open={(h) => { if (!two && side !== 'owner') setKey(null); ctx.open(h); }} onBack={side === 'owner' || two ? null : () => setKey(null)} onChange={() => void load()} /> : null;
  return (
    <View testID="messenger" style={side === 'owner' || !tablet ? null : { flexDirection: 'row', gap: 16 }}>
      {side === 'owner' ? null : <View key="list" style={two ? { flex: 0.42, minWidth: 0 } : null}>{listView}</View>}
      {side === 'owner' || two ? (
        <View key="pane" ref={fill.ref} onLayout={fill.onLayout} style={[RAISED, { height: fill.height, overflow: 'hidden', backgroundColor: PAGE }, two && { flex: 0.58, minWidth: 0 }]}>
          {chat ?? <View style={{ flex: 1, justifyContent: 'center' }}><Nothing icon="chat" title="Choose a conversation." /></View>}
        </View>) : (
        <Modal visible={!!chat} animationType={reduce ? 'none' : 'fade'} onRequestClose={() => setKey(null)} statusBarTranslucent>
          <AtEdges>{(at) => <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} low={at.bottom} style={{ flex: 1, backgroundColor: color.white, paddingTop: at.top, paddingBottom: at.bottom, paddingHorizontal: Math.max(0, gutter - 16) }}>{chat}</KeyboardAvoidingView>}</AtEdges>
        </Modal>)}
      {newChat && side === 'staff' ? <NewChat admin={!!list?.admin} onClose={() => setNewChat(false)} onOpen={(k) => { setNewChat(false); void load(); setKey(k); }} /> : null}
    </View>
  );
};

/** The list while it loads: rows of its own shape, not a word. */
const Waiting = () => (
  <View style={[RAISED, { overflow: 'hidden' }]} accessible accessibilityLabel="Loading">{[0.5, 0.7, 0.4, 0.6].map((w, i) => (
    <View key={i} style={s.row}><View style={[s.ghost, { width: 48, height: 48, borderRadius: 24 }]} /><View style={{ flex: 1, gap: 8 }}><View style={[s.ghost, { width: `${w * 80}%` }]} /><View style={[s.ghost, { width: `${w * 120}%` }]} /></View></View>))}</View>
);

const KIND_ICON: Record<Msg.Kind, IconName> = { r: 'user', o: 'car', l: 'spark', p: 'phone', c: 'chat', g: 'users' };
/** Who a conversation is with: their letters, and a small mark for what kind it is. */
function Face({ kind, title, size = 48 }: { kind: Msg.Kind; title: string; size?: number }) {
  const mark = Math.round(size * 0.42);
  const named = /^[A-Za-z\u00C0-\u024F]/.test(title.trim());
  return (
    <View style={{ width: size, height: size }}>
      {kind === 'g' || !named ? <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: kind === 'g' ? OUT : color.hair, alignItems: 'center', justifyContent: 'center' }}><Icon name={kind === 'g' ? 'users' : KIND_ICON[kind]} size={size * 0.48} tint={kind === 'g' ? color.white : color.nightLine} /></View>
        : <Avatar name={title} size={size} />}
      {named && kind !== 'g' && kind !== 'r' ? <View style={{ position: 'absolute', right: -3, bottom: -2, width: mark, height: mark, borderRadius: mark / 2, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: HAIR }}><Icon name={KIND_ICON[kind]} size={mark * 0.62} tint={color.ink} stroke={2} /></View> : null}
    </View>
  );
}

/** Each booking's picture: its car's card photo (REQ-1425). */
type Pics = Record<string, CarPic>;

function RowItem({ r, on, now, first, pic, onOpen }: { r: Msg.Row; on: boolean; now: number; first: boolean; /** the renter's list: the booking's car (null: not made yet) */ pic?: CarPic | null; onOpen: () => void }) {
  const wait = Msg.waitWords(r.waiting_since, now);
  const last = r.typing ? 'typing' : `${r.last_dir === 'out' ? 'You: ' : ''}${r.last_body ?? 'No messages yet'}`;
  const trip = pic !== undefined;
  const title = trip ? r.sub ?? r.title : r.title;
  const under = [trip ? r.title : r.sub, r.ref, r.assigned_name ? `With ${r.assigned_name}` : null].filter(Boolean).join(' · ');
  const fresh = r.unread > 0;
  return (
    <Pressable testID="msg-row" accessibilityRole="button" accessibilityLabel={[r.title, trip ? r.sub : null, fresh ? `${r.unread} unread` : null, wait ? `waiting ${wait}` : null, r.pinned ? 'pinned' : null, r.muted ? 'muted' : null, last].filter(Boolean).join(', ')} onPress={onOpen}
      style={({ pressed }) => [s.row, (on || pressed) && { backgroundColor: PAGE }]}>
      {first ? null : <View style={[s.hair, { left: trip ? 104 : 74 }]} />}
      {trip ? <CarStage {...picOf(pic)} style={{ width: 78, height: 52 }} icon={26} /> : <Face kind={r.kind} title={r.title} />}
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: trip ? 'flex-start' : 'center', gap: 6 }}>
          <Text numberOfLines={trip ? 2 : 1} style={[s.name, fresh && { fontFamily: font.display }]}>{title}</Text>
          {r.pinned ? <Icon name="pinned" size={14} tint={GREY} /> : null}{r.muted ? <Icon name="mute" size={14} tint={GREY} /> : null}
          <View style={{ flex: 1 }} />
          <Text numberOfLines={1} style={[s.time, fresh && !r.muted && { color: color.red, fontFamily: font.semi }]}>{Msg.shortWhen(r.last_at, now)}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={[s.last, fresh && { color: color.ink, fontFamily: font.medium }, r.typing && { color: color.okStrong }]}>{last}</Text>
          {fresh ? <View style={[s.badge, r.muted && { backgroundColor: color.onDarkSoft }]}><Text allowFontScaling={false} style={s.badgeT}>{r.unread > 99 ? '99+' : r.unread}</Text></View> : null}
        </View>
        {under || wait ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
          {wait ? <Pill label={`Waiting ${wait}`} tone="red" /> : null}{under ? <Text numberOfLines={1} style={s.under}>{under}</Text> : null}</View> : null}
      </View>
    </Pressable>
  );
}

function Chat({ side, convo, row, base, field, keep, pic, open, onBack, onChange }: {
  side: Side; convo: string; row: Msg.Row | null; base: string; field: boolean; keep: Keep; pic: CarPic | null; open: (href: string) => void; onBack: (() => void) | null; onChange: () => void;
}) {
  const m = useMsg();
  const [t, setT] = useState<Msg.Thread | null>(keep.t ?? null);
  const [err, setErr] = useState('');
  const [menu, setMenu] = useState(false);
  const [info, setInfo] = useState(false);
  const [handover, setHandover] = useState(false);
  const [cars, setCars] = useState<Pics>({});
  // REQ-1400, as on the website: the words show the moment Send is pressed, marked until the server has them
  const [sending, setSending] = useState<{ convo: string; body: string } | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  usePullHold(true); // the conversation renews itself; a drag down in it only reads back up
  const newest = useNewest(() => scroll.current?.scrollToEnd({ animated: false }));
  const load = useCallback(async () => {
    try {
      const x = side === 'staff' ? await m.read<Msg.Thread>('staff', 'thread', { key: convo }) : Msg.customerThread(side, convo, await m.read<Msg.CustomerThread>(side, 'thread', side === 'renter' ? { booking: convo } : {}));
      keep.t = x; setT(x); setErr('');
    } catch (e) { setErr(words(e, 'Could not load')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, convo]);
  useEffect(() => { void load(); }, [load]);
  usePoll(() => void load(), 2500);
  const trips = side === 'staff' ? t?.context?.bookings ?? [] : [];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (trips.length) void m.read<Pics>('staff', 'pics', { key: convo }).then(setCars, () => undefined); }, [trips.length, convo]);
  const act = async (action: string, p: Record<string, unknown> = {}) => {
    try { await m.act('staff', action, { key: convo, ...p }); await load(); onChange(); } catch (e) { setErr(words(e, 'That did not work')); }
  };
  const { title, sub } = Msg.chatHeading(side, convo, row, t);
  const kind: Msg.Kind = t?.kind ?? row?.kind ?? 'r';
  const trip = trips[0];
  const from = (href: string) => { setInfo(false); open(href); };
  const item = (run: () => void) => () => { setMenu(false); run(); };
  return (
    <View testID="msg-chat" style={{ flex: 1, backgroundColor: PAGE }}>
      <View style={s.top}>
        {onBack ? <RoundButton icon="back" label="Back" onPress={onBack} testID="msg-back" plain /> : <View style={{ width: 8 }} />}
        <Pressable disabled={side !== 'staff' || !t?.context} accessibilityRole={side === 'staff' ? 'button' : undefined} accessibilityHint={side === 'staff' ? 'Details' : undefined} onPress={() => setInfo(true)} style={s.who}>
          {side === 'renter' ? <CarStage {...picOf(pic)} style={{ width: 60, height: 40, borderRadius: radius.md }} icon={22} /> : side === 'owner' ? <IconTile icon="chat" size={40} tone="red" /> : <Face kind={kind} title={title} size={40} />}
          <View style={{ flex: 1, minWidth: 0 }}><Text accessibilityRole="header" numberOfLines={1} style={s.whoT}>{title}</Text>{sub ? <Text numberOfLines={1} style={s.whoS}>{sub}</Text> : null}</View>
        </Pressable>
        {side === 'staff' && t ? <RoundButton icon="more" label="More" onPress={() => setMenu(true)} testID="msg-more" plain /> : null}
      </View>
      {trip ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${trip.car ?? 'Booking'}, ${trip.number}. Details`} onPress={() => setInfo(true)} style={({ pressed }) => [s.trip, pressed && { backgroundColor: color.wash }]}>
          <CarStage {...picOf(cars[trip.number])} style={{ width: 62, height: 42, borderRadius: radius.md }} icon={22} />
          <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={s.tripT}>{trip.car ?? trip.number}</Text><Text numberOfLines={1} style={s.whoS}>{dayWords(trip.pickup_at)} to {dayWords(trip.return_at)} · {trip.status.replace(/_/g, ' ')}</Text></View>
          <Icon name="next" size={16} tint={color.groupedMark} />
        </Pressable>) : null}
      <InnerScroll ref={scroll} testID="msg-log" style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 12, paddingBottom: 12 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" onScroll={newest.onScroll} onContentSizeChange={newest.onContentSizeChange} onLayout={newest.onContentSizeChange}>
        {!t ? <Text style={[s.whoS, { textAlign: 'center' }]}>Loading</Text> : !t.items.length ? <View style={{ flex: 1, justifyContent: 'center' }}><Nothing icon="chat" title="No messages yet. Say hello." /></View>
          : t.items.map((x, i) => <Bubble key={x.id} m={x} prev={t.items[i - 1]} next={t.items[i + 1]} side={side} convo={convo} theirRead={t.their_read} />)}
        {sending?.convo === convo ? <View testID="msg-sending" style={{ opacity: 0.6 }}><BubbleBox mine><Text style={said(true)}>{sending.body}</Text></BubbleBox><Under mine>Sending</Under></View> : null}
        {t?.typing.length ? <Typing label={Msg.typingWords(t.typing)} /> : null}
      </InnerScroll>
      {err ? <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}><Notice tone="bad">{err}</Notice></View> : null}
      {t ? <Composer keep={keep} side={side} convo={convo} t={t} field={field} onSent={async () => { newest.now(); await load(); onChange(); }} onErr={setErr} onSending={(body) => { setSending(body === null ? null : { convo, body }); newest.now(); }} /> : null}
      <Drawer open={menu} title={title} onClose={() => setMenu(false)}>
        <ListRow icon="info" label="Details" onPress={item(() => setInfo(true))} testID="msg-details" />
        <ListRow icon="pinned" label={t?.state?.pinned ? 'Unpin' : 'Pin'} onPress={item(() => void act('pin', { on: !t?.state?.pinned }))} testID="msg-pin" />
        <ListRow icon="mute" label={t?.state?.muted ? 'Unmute' : 'Mute'} onPress={item(() => void act('mute', { on: !t?.state?.muted }))} testID="msg-mute" />
        {t && t.kind !== 'g' ? <ListRow icon="users" label="Hand over" value={t.assigned ? `With ${t.assigned.name}` : null} onPress={item(() => setHandover(true))} testID="msg-handover" /> : null}
      </Drawer>
      {info && t?.context ? <Sheet title="Details" done="Done" onClose={() => setInfo(false)}><Details c={t.context} t={t} title={title} cars={cars} base={base} open={from} /></Sheet> : null}
      {handover && t ? <HandOver current={t.assigned?.user_id ?? null} onClose={() => setHandover(false)} onSave={async (to, note) => { setHandover(false); await act('assign', { to, body: note }); }} /> : null}
    </View>
  );
}
const dayWords = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Toronto' });
const clockOf = (iso: string) => new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' });
/** One after the other by the same person the same way, within ten minutes: one stretch, with one line under it. */
const together = (a: Msg.Item | undefined, b: Msg.Item | undefined) => !!a && !!b && a.dir === b.dir && (a.dir === 'in' || a.dir === 'out') && a.by === b.by && a.channel === b.channel && Msg.dayOf(a.at) === Msg.dayOf(b.at) && Math.abs(Date.parse(b.at) - Date.parse(a.at)) < 600_000;

function Bubble({ m, prev, next, side, convo, theirRead }: { m: Msg.Item; prev: Msg.Item | undefined; next: Msg.Item | undefined; side: Side; convo: string; theirRead: string | null }) {
  const day = !prev || Msg.dayOf(prev.at) !== Msg.dayOf(m.at) ? <DayLine>{Msg.dayOf(m.at)}</DayLine> : null;
  if (m.dir === 'sys') return <>{day}<SysLine>{m.body}</SysLine></>;
  if (m.channel === 'call') return <>{day}<SysLine icon="phone">{`${m.body ?? 'Call'} · ${clockOf(m.at)}`}</SysLine></>;
  if (m.dir === 'note') return (<>{day}
    <BubbleBox mine={false} tone="note" testID="msg-note">
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><Icon name="pencil" size={15} tint={color.warn} /><Text style={{ fontFamily: font.semi, fontSize: textSize.xs, color: color.warn, flexShrink: 1 }}>Staff note, not sent{m.by ? `: ${m.by}` : ''}</Text></View>
      <Text style={said(false)}>{m.body}</Text><Text style={{ fontFamily: font.text, fontSize: textSize['2xs'], color: color.warn }}>{clockOf(m.at)}</Text>
    </BubbleBox></>);
  const out = m.dir === 'out';
  const first = !together(prev, m), last = !together(m, next);
  const tk = Msg.ticks(m, theirRead);
  const via = side === 'staff' && m.channel !== 'staff' ? Msg.channelLabel(m.channel) : '';
  const meta = [clockOf(m.at), via, side === 'staff' ? m.booking : null, out && m.by && side === 'staff' ? `Sent by ${m.by}` : null, tk ? Msg.TICK_WORDS[tk] : null].filter(Boolean).join(' · ');
  const photo = m.file?.kind === 'photo';
  return (<>{day}
    {first && !out && m.by ? <Text style={s.by}>{m.by}</Text> : null}
    <BubbleBox mine={out} first={first} last={last} bare={photo} testID="msg-bubble">
      {m.file ? <FileView side={side} convo={convo} f={m.file} light={out} /> : null}
      {m.body ? <Text selectable style={[said(out), photo && { paddingHorizontal: 11, paddingBottom: 6 }]}>{m.subject && m.channel === 'email' ? <Text style={{ fontFamily: font.semi }}>{`${m.subject}\n`}</Text> : null}{m.body}</Text> : null}
    </BubbleBox>
    {last || tk === 'failed' ? <Under mine={out} bad={tk === 'failed'} testID={tk ? 'msg-tick' : undefined}>{meta}</Under> : null}</>);
}

function FileView({ side, convo, f, light }: { side: Side; convo: string; f: Msg.MsgFile; light: boolean }) {
  const m = useMsg();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { if (f.kind === 'photo') void m.fileUrl(side, side === 'staff' ? convo : '', f.id).then(setUrl, () => undefined); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [f.id]);
  const openIt = async () => { try { const u = url ?? await m.fileUrl(side, side === 'staff' ? convo : '', f.id); if (f.kind === 'voice') { await setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined); createAudioPlayer(u).play(); } else await WebBrowser.openBrowserAsync(u); } catch { /* the link failed: nothing opens */ } };
  if (f.kind === 'photo') return <Pressable accessibilityRole="imagebutton" accessibilityLabel={f.name} onPress={() => void openIt()} testID={url ? undefined : 'msg-file'} style={{ width: 236, maxWidth: '100%', aspectRatio: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: color.fillLine, alignItems: 'center', justifyContent: 'center' }}>
    {url ? <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : <Icon name="image" size={34} tint={color.mark} />}</Pressable>;
  const voice = f.kind === 'voice';
  return <Pressable accessibilityRole="button" onPress={() => void openIt()} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }} testID="msg-file">
    <View style={{ width: 36, height: 36, borderRadius: voice ? radius.pill : radius.md, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' }}><Icon name={voice ? 'play' : 'file'} size={20} tint={color.white} /></View>
    <View style={{ flexShrink: 1 }}><Text numberOfLines={2} style={[said(light), { fontFamily: font.semi }]}>{voice ? 'Play the voice note' : f.name}</Text>{voice ? null : <Text style={{ fontFamily: font.text, fontSize: textSize.xs, color: light ? color.onDarkSoft : GREY }}>{`${Math.max(1, Math.round(f.bytes / 1024))} KB`}</Text>}</View></Pressable>;
}

function Composer({ keep, side, convo, t, field, onSent, onErr, onSending }: { keep: Keep; side: Side; convo: string; t: Msg.Thread; field: boolean; onSent: () => Promise<void>; onErr: (s: string) => void; onSending: (body: string | null) => void }) {
  const m = useMsg();
  const [text, setText] = useState(keep.text ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(!!keep.note);
  const [choice, setChoice] = useState<Msg.ReplyBy | null>(keep.choice ?? null);
  Object.assign(keep, { text, note, choice });
  const [tray, setTray] = useState(false);
  const [quick, setQuick] = useState<Msg.QuickReply[] | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [rec, setRec] = useState(false);
  const typed = useRef(0);
  const ctx = t.context;
  const stopped = !!(ctx?.texts_stopped || ctx?.opted_out);
  const choices = side === 'staff' ? Msg.replyChoices(t.kind, { textsStopped: stopped, field }) : [];
  const by = side === 'staff' ? Msg.replyBy(t.kind, t.items, { textsStopped: stopped, field, choice }) : 'portal';
  const [anyway, setAnyway] = useState(false);
  const held = side === 'staff' && !note && Msg.emailHeld(t.kind, by, ctx);
  const target = side === 'renter' ? { booking: convo } : side === 'staff' ? { key: convo } : {};
  const canFile = side !== 'staff' || by === 'portal' || by === 'post';

  // REQ-1370: files are kept on the phone at once and sent in the background, as messages of their own (src/photo-queue.ts);
  // writing and sending go on meanwhile
  const prefix = `msg:${side}:${convo}:`;
  const queued = useQueue();
  const coming = queued.items.filter((x) => x.job.startsWith(prefix) && !x.error).length;
  const going = queued.saves.filter((f) => f.group.startsWith(prefix) && !f.error).length;
  const were = useRef(going);
  useEffect(() => { if (going < were.current) void onSent(); were.current = going; }, [going]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (body: string) => {
    if (!body.trim()) return;
    setBusy(true); onErr('');
    let unsent = false;
    const shown = !note; // a note is not a message
    if (shown) { onSending(body); setText(''); }
    try {
      if (side !== 'staff') await m.act(side, 'send', { ...target, body });
      else if (note) await m.act('staff', 'note', { key: convo, body });
      else {
        const email = held && anyway;
        const r = await m.act<{ emailed?: boolean }>('staff', 'reply', { key: convo, by, body, booking: ctx?.bookings?.[0]?.number, email_anyway: email });
        unsent = r?.emailed === false && (!held || email);
      }
      if (!shown) setText(''); setAnyway(false);
      await onSent();
      if (unsent) onErr(Msg.NOT_EMAILED_WORDS);
    } catch (e) {
      if (shown) setText((typed) => (typed ? `${body}\n${typed}` : body)); // the words come back, ahead of anything typed since
      onErr(words(e, 'Not sent'));
    }
    if (shown) onSending(null);
    setBusy(false);
  };
  // several go one after another, the typed words with the last one
  const attach = async (files: Array<{ uri: string; name: string; type: string }>) => {
    onErr('');
    const once = randomUUID();
    const group = `${prefix}${once}`;
    const tags: string[] = [];
    for (const f of files) {
      const tag = randomUUID();
      if (!(await queueFile({ job: group, seq: 0, shot: 'message', fields: { via: 'msg.upload', tag, side, key: side === 'staff' ? convo : '', name: f.name } }, f))) { onErr(NOT_KEPT); break; }
      tags.push(tag);
    }
    if (!tags.length) return;
    const p = side === 'staff' ? { key: convo, by, booking: ctx?.bookings?.[0]?.number } : target;
    const m0: FileMessages = { side, action: side === 'staff' ? 'reply' : 'send', p, words: keep.text ?? '', anyway: held && anyway, files: tags, once, notEmailed: Msg.NOT_EMAILED_WORDS, held };
    finishWhenSent(group, 'messages', m0, 'Your message');
    setText(''); setAnyway(false);
  };
  const photo = async (library: boolean) => {
    if (library) {
      const r = await pickPhotos({ many: true });
      if (!r.ok) { if (r.text) onErr(r.text); return; }
      await attach(r.files);
      return;
    }
    const r = await takePhoto({ library }); if (r.ok) await attach([r.shot]); else { const why = photoProblem(r); if (why) onErr(why); }
  };
  const pdf = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], copyToCacheDirectory: true, multiple: false }).catch(() => null);
    const a = r && !r.canceled ? r.assets[0] : null;
    if (a) await attach([{ uri: a.uri, name: a.name, type: a.mimeType ?? 'application/pdf' }]);
  };
  const voice = async () => {
    try {
      if (rec) { await recorder.stop(); setRec(false); const uri = recorder.uri; if (uri) await attach([{ uri, name: 'voice-note.m4a', type: 'audio/mp4' }]); return; }
      const g = await requestRecordingPermissionsAsync();
      if (!g.granted) { onErr('CarmaCars cannot use the microphone. Allow it in the phone\'s Settings, then try again.'); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync(); recorder.record(); setRec(true);
    } catch { setRec(false); onErr('The voice note could not be recorded. Try again.'); }
  };
  const openQuick = async () => { if (quick) { setQuick(null); return; } try { setQuick(await m.read<Msg.QuickReply[]>('staff', 'quick_replies')); } catch { setQuick([]); } };

  const pick = (run: () => void) => () => { setTray(false); run(); };
  const tools: Array<{ icon: IconName; label: string; run: () => void; id: string }> = [
    ...(canFile ? [{ icon: 'image' as const, label: 'Photo', run: () => void photo(true), id: 'msg-photo' }, { icon: 'camera' as const, label: 'Camera', run: () => void photo(false), id: 'msg-camera' }, { icon: 'file' as const, label: 'File', run: () => void pdf(), id: 'msg-attach' }] : []),
    ...(side === 'staff' ? [{ icon: 'bolt' as const, label: 'Quick', run: () => void openQuick(), id: 'msg-quick' }] : [])];
  const mode = (id: string, label: string, on: boolean, press: () => void, icon?: IconName) => (
    <Pressable key={id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={press} testID={id} hitSlop={{ top: 6, bottom: 6 }} style={[s.mode, on && { backgroundColor: icon ? color.warnSoft : color.hair }]}>
      {icon ? <Icon name={icon} size={15} tint={on ? color.warn : GREY} /> : null}<Text style={[s.modeT, on && { color: icon ? color.warn : color.ink, fontFamily: font.semi }]}>{label}</Text></Pressable>);
  return (
    <View testID="msg-compose" style={{ backgroundColor: color.white, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR }}>
      {side === 'staff' && t.kind !== 'g' ? (<>
        <FadeRow tint={color.white} style={{ paddingHorizontal: 12, paddingTop: 8, flexGrow: 0 }} contentContainerStyle={{ gap: 4, alignItems: 'center' }}>
          {(choices.length ? choices : [by]).map((c) => mode(`msg-by-${c}`, Msg.REPLY_WORDS[c], !note && by === c, () => { setNote(false); if (choices.length > 1) setChoice(c); }))}
          {mode('msg-note-mode', 'Staff note (not sent)', note, () => { setTray(false); setQuick(null); setNote(!note); }, 'pencil')}
        </FadeRow>
        {!note && stopped ? <Text style={[s.whoS, { paddingHorizontal: 16, paddingTop: 6 }]}>Texts stopped by the customer</Text> : null}
        {held ? <View testID="msg-held" style={{ paddingHorizontal: 12, paddingTop: 6, gap: 4, alignItems: 'flex-start' }}><Text style={s.whoS}>{Msg.EMAIL_HELD_WORDS}</Text>
          {mode('msg-email-anyway', Msg.EMAIL_ANYWAY_WORDS, anyway, () => setAnyway(!anyway), 'mail')}</View> : null}
      </>) : null}
      {coming ? <Text testID="msg-sending" accessibilityLiveRegion="polite" style={[s.whoS, { paddingHorizontal: 16, paddingTop: 6 }]}>{`Sending ${coming} file${coming === 1 ? '' : 's'}. You can go on.`}</Text> : null}
      {quick ? <ScrollView style={{ maxHeight: 220, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 10, gap: 8 }} keyboardShouldPersistTaps="handled">{quick.length ? quick.map((r) => (
        <Pressable key={r.id} accessibilityRole="button" onPress={() => { setText(Msg.fillReply(r.body, ctx, Msg.clockWhen)); setQuick(null); }} style={({ pressed }) => [s.quick, pressed && { backgroundColor: color.hair }]}>
          <Text style={{ fontFamily: font.semi, fontSize: textSize.sub, color: color.ink }}>{r.label}</Text><Text numberOfLines={2} style={s.whoS}>{r.body}</Text></Pressable>)) : <Small>No quick replies yet.</Small>}</ScrollView> : null}
      {rec ? (
        <View style={s.rec}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.red }} /><Text style={{ flex: 1, fontFamily: font.medium, fontSize: textSize.body, color: color.ink }}>Recording</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Stop and send" onPress={() => void voice()} testID="msg-voice" style={({ pressed }) => [s.fresh, pressed && { backgroundColor: color.redPressed }]}><Icon name="send" size={18} tint={color.white} stroke={2.4} /><Text style={s.freshT}>Stop and send</Text></Pressable></View>
      ) : (
        <ChatBar value={text} canSend={!!text.trim()} busy={busy} onSend={() => void send(text)} placeholder={note ? 'A note only staff see' : 'Message'} label={note ? 'Staff note' : 'Message'} sendLabel={note ? 'Add note' : 'Send'} tone={note ? 'note' : undefined} inputID="msg-input" sendID="msg-send"
          onChange={(v) => { setText(v); if (!note && Date.now() - typed.current > 3000) { typed.current = Date.now(); void m.act(side, 'typing', target).catch(() => undefined); } }}
          left={!note && tools.length ? <RoundButton icon={tray ? 'close' : 'plus'} label={tray ? 'Close' : 'Add'} on={tray} onPress={() => { setQuick(null); setTray(!tray); }} disabled={busy} testID="msg-add" size={36} /> : undefined}
          right={!note && canFile ? <RoundButton icon="mic" label="Voice" onPress={() => void voice()} disabled={busy} testID="msg-voice" plain /> : undefined} />)}
      {tray ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, paddingTop: 6, paddingBottom: 12 }}>{tools.map((x) => (
        <Pressable key={x.id} accessibilityRole="button" accessibilityLabel={x.label} disabled={busy} onPress={pick(x.run)} testID={x.id} style={({ pressed }) => [{ width: '25%', minWidth: 76, alignItems: 'center', gap: 6, paddingVertical: 4 }, pressed && { opacity: 0.6 }]}>
          <IconTile icon={x.icon} size={54} /><Text style={{ fontFamily: font.medium, fontSize: textSize.xs, color: color.ink }}>{x.label}</Text></Pressable>))}</View> : null}
    </View>
  );
}

/** Who this is with and their booking, car or lead, each a tap from its own page. */
function Details({ c, t, title, cars, base, open }: { c: Msg.Context; t: Msg.Thread; title: string; cars: Pics; base: string; open: (href: string) => void }) {
  const b = base || '/staff';
  const { width } = useWindow();
  const at = (n: string, tab?: string) => open(`${b}/bookings/${encodeURIComponent(n)}${tab ? `?tab=${tab}` : ''}`);
  return (
    <View testID="msg-info" style={{ gap: 16 }}>
      <View style={{ alignItems: 'center', gap: 8 }}><Face kind={t.kind} title={c.name ?? title} size={76} />
        <Text accessibilityRole="header" style={[type.h2, { textAlign: 'center' }]}>{c.name ?? Msg.KIND_WORDS[t.kind]}</Text><Text style={s.whoS}>{Msg.KIND_WORDS[t.kind]}</Text></View>
      {t.assigned ? <View style={[RAISED, s.card]}><View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}><Avatar name={t.assigned.name} size={40} />
        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.tripT}>Handed to {t.assigned.name}</Text>{t.assigned.by ? <Text style={s.whoS}>By {t.assigned.by}</Text> : null}</View></View>{t.assigned.note ? <Text style={said(false)}>{t.assigned.note}</Text> : null}</View> : null}
      {c.kind === 'renter' ? (<>
        {c.texts_stopped ? <Pill label="This renter stopped our texts." tone="warn" /> : null}
        {(c.bookings ?? []).map((k) => (
          <View key={k.number} style={[RAISED, { overflow: 'hidden' }]} testID="msg-booking">
            <CarStage {...picOf(cars[k.number])} style={{ height: carHeight(width - 64), borderRadius: 0 }} icon={48}><View style={{ position: 'absolute', left: 12, top: 12 }}><Pill label={k.status.replace(/_/g, ' ')} tone="ink" /></View></CarStage>
            <View style={{ padding: 14, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}><Text style={[s.tripT, { flexGrow: 1, flexShrink: 1, fontSize: textSize.d4, lineHeight: 23 }]}>{k.car ?? k.number}</Text>{k.total_cents != null ? <Text style={[s.tripT, { fontFamily: font.display, fontSize: textSize.d4, lineHeight: 23 }]}>{`$${(k.total_cents / 100).toFixed(2)}`}</Text> : null}</View>
              <Text style={s.whoS}>{k.number} · {Msg.clockWhen(k.pickup_at)} to {Msg.clockWhen(k.return_at)}</Text>
            </View>
            <View style={s.line}><ListRow icon="calendar" label="Open" onPress={() => at(k.number)} /></View>
            <View style={s.line}><ListRow icon="money" label="Payment link" onPress={() => at(k.number, 'money')} /></View>
            <View style={s.line}><ListRow icon="file" label="Request documents" onPress={() => at(k.number, 'documents')} /></View>
          </View>))}
        <Button label="Send an offer" onPress={() => open(`${b}/offers/new`)} />
      </>) : null}
      {c.kind === 'lead' ? <><View style={[RAISED, s.card]}><Text style={s.tripT}>{c.lead_kind ?? 'Lead'}</Text><Text style={s.whoS}>{[c.status, c.car, c.assigned ? `Claimed by ${c.assigned}` : 'Not claimed'].filter(Boolean).join(' · ')}</Text></View>
        <ListGroup><ListRow icon="user" label="Open the lead" onPress={() => open(`${b}/${b === '/admin' ? 'sales-leads' : 'leads'}?lead=${c.id}`)} /></ListGroup><Button label="Send an offer" onPress={() => open(`${b}/offers/new`)} /></> : null}
      {c.kind === 'owner' ? <>{(c.cars ?? []).length ? <ListGroup title="Cars">{(c.cars ?? []).map((x) => <ListRow key={x} icon="car" label={x} />)}</ListGroup> : null}
        <ListGroup><ListRow icon="user" label="Open the owner" onPress={() => open(b === '/admin' ? `/admin/owners/${c.id}` : '/staff/owners')} /></ListGroup></> : null}
      {c.kind === 'chat' ? <ListGroup title={`Live chat ${c.number ?? ''}`} foot={[c.status, c.page ? `Started on ${c.page}` : null].filter(Boolean).join(' · ')}><ListRow icon="chat" label="Take over, hand back or close" onPress={() => open(`${b}/visitors?view=chat&id=${c.id}`)} /></ListGroup> : null}
      {c.kind === 'number' ? <Text style={[s.whoS, { textAlign: 'center' }]}>A number we could not match to a renter, owner or lead. {c.opted_out ? 'It stopped our texts.' : ''}</Text> : null}
      {c.kind === 'staff' && t.members ? <People title={`${t.members.length} members`} foot={c.group_kind === 'team' ? 'Members come from the staff roles.' : undefined} people={t.members} /> : null}
    </View>
  );
}

/** Colleagues, each with their letters: to read, to choose one (on) or to open a chat with. */
function People({ title, foot, people, on, onPick, testID }: { title?: string; foot?: string; people: Msg.Person[]; on?: (id: string) => boolean; onPick?: (id: string) => void; testID?: string }) {
  return (
    <ListGroup title={title} foot={foot}>{people.map((x) => (
      <Pressable key={x.id} disabled={!onPick} accessibilityRole={!onPick ? undefined : on ? 'checkbox' : 'button'} accessibilityLabel={x.name} accessibilityState={on ? { checked: on(x.id) } : undefined} onPress={() => onPick?.(x.id)} testID={testID} style={({ pressed }) => [s.person, pressed && { backgroundColor: PAGE }]}>
        {x.id ? <Avatar name={x.name} size={36} /> : <IconTile icon="back" size={36} />}<Text style={{ flex: 1, minWidth: 0, fontFamily: font.text, fontSize: textSize.lead, color: color.ink }}>{x.name}</Text>
        {on ? <View style={[s.dot, on(x.id) && { backgroundColor: color.red, borderColor: color.red }]}>{on(x.id) ? <Icon name="tick" size={14} tint={color.white} stroke={3} /> : null}</View> : onPick ? <Icon name="next" size={16} tint={color.groupedMark} /> : null}
      </Pressable>))}</ListGroup>
  );
}

function usePeople() {
  const m = useMsg();
  const [people, setPeople] = useState<Msg.Person[] | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void m.read<Msg.Person[]>('staff', 'people').then(setPeople, () => setPeople([])); }, []);
  return people;
}

function Sheet({ title, onClose, children, done = 'Cancel', foot }: { title: string; onClose: () => void; children: ReactNode; done?: string; /** the one action, always in reach */ foot?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { gutter } = useLayout();
  const side = Math.max(space.lg, gutter);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: PAGE, paddingTop: Platform.OS === 'ios' ? 0 : insets.top }}>
        <View style={s.sheetTop}><Text accessibilityRole="header" style={[type.h3, { flex: 1, minWidth: 0, fontSize: textSize.title, lineHeight: 25 }]}>{title}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: 4 }}><Text style={{ fontFamily: font.semi, fontSize: textSize.lead, color: color.ink }}>{done}</Text></Pressable></View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: side, paddingTop: 8, paddingBottom: insets.bottom + space.xl, gap: space.md }}>{children}</ScrollView>
        {foot ? <View style={{ paddingHorizontal: side, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 12), backgroundColor: color.white, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR }}>{foot}</View> : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function HandOver({ current, onClose, onSave }: { current: string | null; onClose: () => void; onSave: (to: string | null, note: string) => Promise<void> }) {
  const people = usePeople();
  const [to, setTo] = useState(current ?? '');
  const [note, setNote] = useState('');
  return (
    <Sheet title="Hand over this conversation" onClose={onClose} foot={<Button label={to ? 'Hand over' : 'Take it back'} onPress={() => void onSave(to || null, note)} testID="msg-handover-save" style={{ marginBottom: 0 }} />}>
      <View style={[RAISED, { padding: 14, paddingBottom: 4, marginBottom: 12 }]}><Field label="Note for them (staff only)" value={note} onChangeText={setNote} multiline maxLength={1000} /></View>
      <People title="To" people={[{ id: '', name: 'Nobody (take it back)' }, ...(people ?? [])]} on={(id) => id === to} onPick={setTo} testID="msg-handover-to" />
    </Sheet>
  );
}

function NewChat({ admin, onClose, onOpen }: { admin: boolean; onClose: () => void; onOpen: (key: string) => void }) {
  const m = useMsg();
  const people = usePeople();
  const [name, setName] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState(false);
  const [err, setErr] = useState('');
  const go = async (action: 'direct' | 'group_create', p: Record<string, unknown>) => {
    try { const r = await m.act<{ key: string }>('staff', action, p); onOpen(r.key); } catch (e) { setErr(words(e, 'That did not work')); }
  };
  const shown = (people ?? []).filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Sheet title={group ? 'Make a named group' : 'New chat'} onClose={group ? () => setGroup(false) : onClose}
      foot={group ? <Button label="Make the group" disabled={!name.trim()} onPress={() => void go('group_create', { name, members })} style={{ marginBottom: 0 }} /> : undefined}>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {group ? (<>
        <Field label="Group name" value={name} onChangeText={setName} maxLength={80} />
        <People people={people ?? []} on={(id) => members.includes(id)} onPick={(id) => setMembers(members.includes(id) ? members.filter((y) => y !== id) : [...members, id])} />
      </>) : (<>
        {(people?.length ?? 0) > 8 ? <View style={s.search}><Icon name="search" size={19} tint={color.mark} /><TextInput value={q} onChangeText={setQ} accessibilityLabel="Find a person" placeholder="Find a person" placeholderTextColor={color.mark} autoCorrect={false} style={s.searchT} testID="msg-find" /></View> : null}
        {admin ? <ListGroup><ListRow icon="users" label="Make a named group" onPress={() => setGroup(true)} testID="msg-group" /></ListGroup> : null}
        {people === null ? <Waiting /> : shown.length ? <People title="Write to a colleague" foot="Your team groups are already in your list." people={shown} onPick={(id) => void go('direct', { to: id })} testID="msg-person" /> : <Nothing icon="search" title="Nobody matches." />}
      </>)}
    </Sheet>
  );
}

const s = StyleSheet.create({
  fresh: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, paddingLeft: 12, paddingRight: 16, borderRadius: 22, backgroundColor: color.red },
  freshT: { fontFamily: font.semi, fontSize: textSize.body, color: color.white },
  search: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: color.hair },
  searchT: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 0, fontFamily: font.text, fontSize: textSize.body, color: color.ink, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } as object : null) },
  filter: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', backgroundColor: color.hair },
  filterT: { fontFamily: font.semi, fontSize: textSize.sm, color: color.nightLine },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 76, paddingVertical: 11, paddingHorizontal: 14 },
  hair: { position: 'absolute', top: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.fillLine },
  ghost: { height: 12, borderRadius: 6, backgroundColor: color.fill },
  name: { flexShrink: 1, fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink },
  time: { flexShrink: 0, fontFamily: font.text, fontSize: textSize.xs, lineHeight: 18, color: GREY },
  last: { flex: 1, minWidth: 0, fontFamily: font.text, fontSize: textSize.sub, lineHeight: 20, color: GREY },
  under: { flexShrink: 1, fontFamily: font.text, fontSize: textSize.xs, lineHeight: 17, color: color.mark },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  badgeT: { color: color.white, fontFamily: font.semi, fontSize: textSize['2xs'] },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingHorizontal: 4, paddingVertical: 6, gap: 4, backgroundColor: color.white, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: HAIR },
  who: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  whoT: { fontFamily: font.display, fontSize: textSize.lead, lineHeight: 22, color: color.ink },
  whoS: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 18, color: GREY },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: color.white, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: HAIR },
  tripT: { fontFamily: font.semi, fontSize: textSize.sub, lineHeight: 20, color: color.ink },
  by: { fontFamily: font.semi, fontSize: textSize['2xs'], lineHeight: 16, color: GREY, marginTop: 12, marginLeft: 8, marginBottom: -6 },
  mode: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 32, paddingHorizontal: 12, borderRadius: 16 },
  modeT: { fontFamily: font.medium, fontSize: textSize.xs, color: GREY },
  quick: { padding: 12, borderRadius: radius.lg, backgroundColor: PAGE, minHeight: TOUCH, gap: 2 },
  rec: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8 },
  card: { padding: 14, gap: 8 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 8 },
  dot: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: color.groupedMark, alignItems: 'center', justifyContent: 'center' },
  sheetTop: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: space.lg, paddingTop: 14, paddingBottom: 6 }
});
