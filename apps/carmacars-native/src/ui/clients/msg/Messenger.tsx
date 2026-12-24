// Mirrors web/src/features/messenger/Messenger.tsx (Messenger): Messages (REQ-982, REQ-983) for staff, the renter and the
// owner. The same list, thread, reply-by and tick rules (web/src/features/messenger/model.ts through @/shared), the same
// reads and actions (mobile routes msg.read and msg.do run server/messenger.ts). On a phone the list, and a chat opens
// full screen with a back button; on a tablet the list beside the chat. Photos from the camera or the library, PDFs
// and voice notes; staff also pin, mute, search, filters, staff-only notes, hand over, quick replies and the details.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { InnerScroll, Modal, useNewest, usePullHold } from '@/ui/modal';
import * as DocumentPicker from 'expo-document-picker';
import * as WebBrowser from 'expo-web-browser';
import { Image } from 'expo-image';
import { createAudioPlayer, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { useApp } from '@/app-state';
import { Msg } from '@/shared';
import { takePhoto, photoProblem } from '@/native';
import { color, font, radius, space, type, TOUCH } from '@/theme';
import { Button, Check, Chip, Field, Notice, Row, Small, Wrap } from '@/ui/kit';
import { useLayout } from '@/ui/layout';
import type { ClientComp } from '../types';
import { usePoll } from '../ops/_kit';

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
    upload: async (side: Side, key: string, file: { uri: string; name: string; type: string }): Promise<{ id: string }> => {
      const r = await api.upload('msg.upload', {}, file, { side, key });
      if (!r.ok) throw new Error(r.message);
      return r.data as { id: string };
    },
    fileUrl: async (side: Side, key: string, id: string): Promise<string> => {
      const r = await api.call('msg.fileUrl', { body: { side, key, id } } as never);
      if (!r.ok) throw new Error(r.message);
      return (r.data as { url: string }).url;
    }
  };
}
const words = (e: unknown, f: string) => (e instanceof Error ? e.message : f);

export const Messenger: ClientComp<P> = ({ p, ctx }) => {
  const m = useMsg();
  const { tablet } = useLayout();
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

  const sorted = Msg.sortRows(rows ?? [], filter);
  const sel = sorted.find((r) => r.convo === key) ?? null;
  const showList = side !== 'owner' && (tablet || !key);
  const showChat = !!key && (tablet || true);

  const listView = (
    <View testID="msg-list" style={{ gap: space.sm, flex: tablet ? 0.42 : undefined }}>
      <Row>
        <View style={{ flex: 1 }}><Field label="Search messages" value={q} onChangeText={setQ} placeholder={side === 'staff' ? 'Name, booking or car' : 'Search bookings'} testID="msg-search" /></View>
        {side === 'staff' ? <Button variant="outline" label="New" onPress={() => setNewChat(true)} testID="msg-new" /> : null}
      </Row>
      {side === 'staff' ? <Wrap>{Msg.FILTERS.map(([f, label]) => <Chip key={f} label={label} on={filter === f} onPress={() => setFilter(f)} testID={`msg-filter-${f}`} />)}</Wrap> : null}
      {side === 'renter' && texts !== null ? <Check label={`Texts from CarmaCars ${texts ? 'on' : 'stopped'}`} on={texts} testID="msg-texts"
        onChange={(on) => { setTexts(on); void m.act('renter', 'stop_texts', { on: !on }).catch(() => setTexts(!on)); }} /> : null}
      {err ? <View style={{ gap: space.sm }}><Notice tone="bad">{err}</Notice><Button label="Try again" variant="outline" onPress={() => void load()} testID="msg-retry" /></View> : null}
      {rows === null ? (err ? null : <Small>Loading</Small>) : !sorted.length
        ? <Small testID="msg-empty">{q ? 'Nothing matches that search.' : side === 'renter' ? 'No messages yet. Messages about your bookings appear here.' : 'No conversations here yet.'}</Small>
        : sorted.map((r) => <RowItem key={r.convo} r={r} on={r.convo === key} now={now} onOpen={() => setKey(r.convo)} />)}
    </View>
  );
  return (
    <View testID="messenger" style={{ flexDirection: tablet ? 'row' : 'column', gap: space.md }}>
      {showList ? listView : null}
      {showChat && key ? <View style={{ flex: tablet ? 0.58 : undefined }}><Chat key={key} side={side} convo={key} row={sel} base={p.base ?? ''} field={!!p.field} open={ctx.open}
        onBack={side === 'owner' || tablet ? null : () => setKey(null)} onChange={() => void load()} /></View>
        : tablet && side !== 'owner' ? <View style={{ flex: 0.58 }}><Small>Choose a conversation.</Small></View> : null}
      {newChat && side === 'staff' ? <NewChat admin={!!list?.admin} onClose={() => setNewChat(false)} onOpen={(k) => { setNewChat(false); void load(); setKey(k); }} /> : null}
    </View>
  );
};

function RowItem({ r, on, now, onOpen }: { r: Msg.Row; on: boolean; now: number; onOpen: () => void }) {
  const wait = Msg.waitWords(r.waiting_since, now);
  const last = r.typing ? 'typing' : `${r.last_dir === 'out' ? 'You: ' : ''}${r.last_body ?? 'No messages yet'}`;
  return (
    <Pressable testID="msg-row" accessibilityRole="button" accessibilityLabel={`${r.title}${r.unread ? `, ${r.unread} unread` : ''}`} onPress={onOpen}
      style={{ flexDirection: 'row', gap: space.sm, minHeight: TOUCH + 16, paddingVertical: space.sm, paddingHorizontal: space.sm, borderRadius: radius.md, backgroundColor: on ? color.track : color.white, borderWidth: 1, borderColor: color.line }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: r.kind === 'g' ? color.black : color.track, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: font.semi, color: r.kind === 'g' ? color.white : color.ink }}>{r.kind === 'g' ? '#' : (r.title.trim().charAt(0) || '?').toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{r.pinned ? 'Pinned · ' : ''}{r.title}{r.muted ? ' · Muted' : ''}</Text>
        <Text numberOfLines={1} style={[type.small, { color: r.typing ? color.ok : color.body }]}>{last}</Text>
        <Text numberOfLines={1} style={type.small}>{[r.sub ?? Msg.KIND_WORDS[r.kind], r.ref, r.assigned_name ? `With ${r.assigned_name}` : null].filter(Boolean).join(' · ')}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={type.small}>{Msg.shortWhen(r.last_at, now)}</Text>
        {r.unread > 0 ? <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: r.muted ? color.quiet : color.red, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: color.white, fontFamily: font.semi, fontSize: 12 }}>{r.unread > 99 ? '99+' : r.unread}</Text></View> : null}
        {wait ? <Text style={[type.small, { color: color.red }]}>Waiting {wait}</Text> : null}
      </View>
    </Pressable>
  );
}

function Chat({ side, convo, row, base, field, open, onBack, onChange }: {
  side: Side; convo: string; row: Msg.Row | null; base: string; field: boolean; open: (href: string) => void; onBack: (() => void) | null; onChange: () => void;
}) {
  const m = useMsg();
  const [t, setT] = useState<Msg.Thread | null>(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState(false);
  const [handover, setHandover] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  usePullHold(true); // the conversation renews itself; a drag down in it only reads back up
  const newest = useNewest(() => scroll.current?.scrollToEnd({ animated: false }));
  const load = useCallback(async () => {
    try {
      if (side === 'staff') setT(await m.read<Msg.Thread>('staff', 'thread', { key: convo }));
      else setT(Msg.customerThread(side, convo, await m.read<Msg.CustomerThread>(side, 'thread', side === 'renter' ? { booking: convo } : {})));
      setErr('');
    } catch (e) { setErr(words(e, 'Could not load')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, convo]);
  useEffect(() => { void load(); }, [load]);
  usePoll(() => void load(), 2500);
  const act = async (action: string, p: Record<string, unknown> = {}) => {
    try { await m.act('staff', action, { key: convo, ...p }); await load(); onChange(); } catch (e) { setErr(words(e, 'That did not work')); }
  };
  const { title, sub } = Msg.chatHeading(side, convo, row, t);
  return (
    <View testID="msg-chat" style={{ gap: space.sm }}>
      <Row style={{ flexWrap: 'wrap' }}>
        {onBack ? <Button variant="ghost" label="‹ Back" onPress={onBack} testID="msg-back" /> : null}
        <View style={{ flex: 1, minWidth: 140 }}><Text accessibilityRole="header" style={type.h3}>{title}</Text>{sub ? <Small>{sub}</Small> : null}</View>
      </Row>
      {side === 'staff' && t ? <Wrap>
        <Chip label={t.state?.pinned ? 'Unpin' : 'Pin'} on={!!t.state?.pinned} onPress={() => void act('pin', { on: !t.state?.pinned })} testID="msg-pin" />
        <Chip label={t.state?.muted ? 'Unmute' : 'Mute'} on={!!t.state?.muted} onPress={() => void act('mute', { on: !t.state?.muted })} testID="msg-mute" />
        {t.kind !== 'g' ? <Chip label="Hand over" on={false} onPress={() => setHandover(true)} testID="msg-handover" /> : null}
        <Chip label="Details" on={info} onPress={() => setInfo(!info)} testID="msg-details" />
      </Wrap> : null}
      {info && t?.context ? <Details c={t.context} t={t} base={base} open={open} /> : null}
      <InnerScroll ref={scroll} testID="msg-log" style={{ maxHeight: 520 }} contentContainerStyle={{ gap: space.xs, paddingVertical: space.sm }} onScroll={newest.onScroll} onContentSizeChange={newest.onContentSizeChange}>
        {!t ? <Small>Loading</Small> : !t.items.length ? <Small>No messages yet. Say hello.</Small>
          : t.items.map((x, i) => <Bubble key={x.id} m={x} prev={t.items[i - 1]} side={side} convo={convo} theirRead={t.their_read} />)}
      </InnerScroll>
      <Small accessibilityLiveRegion="polite">{Msg.typingWords(t?.typing ?? [])}</Small>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {t ? <Composer side={side} convo={convo} t={t} field={field} onSent={async () => { newest.now(); await load(); onChange(); }} onErr={setErr} /> : null}
      {handover && t ? <HandOver current={t.assigned?.user_id ?? null} onClose={() => setHandover(false)} onSave={async (to, note) => { setHandover(false); await act('assign', { to, body: note }); }} /> : null}
    </View>
  );
}

function Bubble({ m, prev, side, convo, theirRead }: { m: Msg.Item; prev: Msg.Item | undefined; side: Side; convo: string; theirRead: string | null }) {
  const day = !prev || Msg.dayOf(prev.at) !== Msg.dayOf(m.at) ? <Text style={[type.small, { textAlign: 'center', marginVertical: space.xs }]}>{Msg.dayOf(m.at)}</Text> : null;
  if (m.dir === 'sys') return <>{day}<Text style={[type.small, { textAlign: 'center' }]}>{m.body}</Text></>;
  if (m.dir === 'note') return (<>{day}
    <View testID="msg-note" style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: color.warnLine, backgroundColor: color.warnSoft, borderRadius: radius.md, padding: space.sm }}>
      <Text style={{ fontFamily: font.semi, color: color.warn }}>Staff note, not sent{m.by ? `: ${m.by}` : ''}</Text>
      <Text style={type.body}>{m.body}</Text><Text style={type.small}>{Msg.clockWhen(m.at)}</Text>
    </View></>);
  const out = m.dir === 'out';
  const tk = Msg.ticks(m, theirRead);
  const via = side === 'staff' && m.channel !== 'staff' ? Msg.channelLabel(m.channel) : '';
  const meta = [Msg.clockWhen(m.at), via, side === 'staff' ? m.booking : null, out && m.by && side === 'staff' ? `Sent by ${m.by}` : null, tk ? Msg.TICK_WORDS[tk] : null].filter(Boolean).join(' · ');
  return (<>{day}
    <View testID="msg-bubble" style={{ alignSelf: out ? 'flex-end' : 'flex-start', maxWidth: '85%', backgroundColor: out ? color.black : color.white, borderWidth: out ? 0 : 1, borderColor: color.line, borderRadius: radius.lg, padding: space.sm, gap: 4 }}>
      {!out && m.by ? <Text style={[type.small, { fontFamily: font.semi }]}>{m.by}</Text> : null}
      {m.file ? <FileView side={side} convo={convo} f={m.file} light={out} /> : null}
      {m.body ? <Text style={[type.body, { color: out ? color.white : color.ink }]}>{m.subject && m.channel === 'email' ? `${m.subject}\n` : ''}{m.body}</Text> : null}
      <Text style={[type.small, { color: out ? color.quiet : color.muted }]} testID={tk ? 'msg-tick' : undefined}>{meta}</Text>
    </View></>);
}

function FileView({ side, convo, f, light }: { side: Side; convo: string; f: Msg.MsgFile; light: boolean }) {
  const m = useMsg();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { if (f.kind === 'photo') void m.fileUrl(side, side === 'staff' ? convo : '', f.id).then(setUrl, () => undefined); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [f.id]);
  const openIt = async () => { try { const u = url ?? await m.fileUrl(side, side === 'staff' ? convo : '', f.id); if (f.kind === 'voice') { await setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined); createAudioPlayer(u).play(); } else await WebBrowser.openBrowserAsync(u); } catch { /* the link failed: nothing opens */ } };
  if (f.kind === 'photo' && url) return <Pressable accessibilityRole="imagebutton" accessibilityLabel={f.name} onPress={() => void openIt()}><Image source={{ uri: url }} style={{ width: 220, height: 220, borderRadius: radius.md }} contentFit="cover" /></Pressable>;
  return <Pressable accessibilityRole="button" onPress={() => void openIt()} style={{ minHeight: 40, justifyContent: 'center' }} testID="msg-file">
    <Text style={[type.body, { color: light ? color.white : color.red, fontFamily: font.semi }]}>{f.kind === 'voice' ? 'Play the voice note' : `${f.name} (${Math.max(1, Math.round(f.bytes / 1024))} KB)`}</Text></Pressable>;
}

function Composer({ side, convo, t, field, onSent, onErr }: { side: Side; convo: string; t: Msg.Thread; field: boolean; onSent: () => Promise<void>; onErr: (s: string) => void }) {
  const m = useMsg();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(false);
  const [choice, setChoice] = useState<Msg.ReplyBy | null>(null);
  const [quick, setQuick] = useState<Msg.QuickReply[] | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [rec, setRec] = useState(false);
  const typed = useRef(0);
  const ctx = t.context;
  const stopped = !!(ctx?.texts_stopped || ctx?.opted_out);
  const choices = side === 'staff' ? Msg.replyChoices(t.kind, { textsStopped: stopped, field }) : [];
  const by = side === 'staff' ? Msg.replyBy(t.kind, t.items, { textsStopped: stopped, field, choice }) : 'portal';
  const target = side === 'renter' ? { booking: convo } : side === 'staff' ? { key: convo } : {};
  const canFile = side !== 'staff' || by === 'portal' || by === 'post';

  const send = async (body: string, fileId?: string) => {
    if (!body.trim() && !fileId) return;
    setBusy(true); onErr('');
    try {
      if (side !== 'staff') await m.act(side, 'send', { ...target, body, file_id: fileId });
      else if (note) await m.act('staff', 'note', { key: convo, body });
      else await m.act('staff', 'reply', { key: convo, by, body, file_id: fileId, booking: ctx?.bookings?.[0]?.number });
      setText('');
      await onSent();
    } catch (e) { onErr(words(e, 'Not sent')); }
    setBusy(false);
  };
  const attach = async (file: { uri: string; name: string; type: string }) => {
    setBusy(true); onErr('');
    try { const r = await m.upload(side, side === 'staff' ? convo : '', file); setBusy(false); await send(text, r.id); }
    catch (e) { onErr(words(e, 'Not sent')); setBusy(false); }
  };
  const photo = async (library: boolean) => { const r = await takePhoto({ library }); if (r.ok) await attach(r.shot); else { const why = photoProblem(r); if (why) onErr(why); } };
  const pdf = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], copyToCacheDirectory: true, multiple: false }).catch(() => null);
    const a = r && !r.canceled ? r.assets[0] : null;
    if (a) await attach({ uri: a.uri, name: a.name, type: a.mimeType ?? 'application/pdf' });
  };
  const voice = async () => {
    try {
      if (rec) { await recorder.stop(); setRec(false); const uri = recorder.uri; if (uri) await attach({ uri, name: 'voice-note.m4a', type: 'audio/mp4' }); return; }
      const g = await requestRecordingPermissionsAsync();
      if (!g.granted) { onErr('CarmaCars cannot use the microphone. Allow it in the phone\'s Settings, then try again.'); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync(); recorder.record(); setRec(true);
    } catch { setRec(false); onErr('The voice note could not be recorded. Try again.'); }
  };
  const openQuick = async () => { if (quick) { setQuick(null); return; } try { setQuick(await m.read<Msg.QuickReply[]>('staff', 'quick_replies')); } catch { setQuick([]); } };

  return (
    <View testID="msg-compose" style={{ gap: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: note ? color.warnSoft : color.field }}>
      {side === 'staff' && t.kind !== 'g' ? (<>
        <Check label="Staff note (not sent)" on={note} onChange={setNote} testID="msg-note-mode" />
        {!note && choices.length > 1 ? <Wrap>{choices.map((c) => <Chip key={c} label={Msg.REPLY_WORDS[c]} on={by === c} onPress={() => setChoice(c)} testID={`msg-by-${c}`} />)}</Wrap>
          : !note ? <Small>Reply by {Msg.REPLY_WORDS[by].toLowerCase()}</Small> : null}
        {!note && stopped ? <Small>Texts stopped by the customer</Small> : null}
      </>) : null}
      {quick ? <View style={{ gap: space.xs }}>{quick.length ? quick.map((r) => (
        <Pressable key={r.id} accessibilityRole="button" onPress={() => { setText(Msg.fillReply(r.body, ctx, Msg.clockWhen)); setQuick(null); }} style={{ padding: space.sm, borderRadius: radius.md, backgroundColor: color.white, minHeight: TOUCH }}>
          <Text style={{ fontFamily: font.semi }}>{r.label}</Text><Text style={type.small}>{r.body}</Text></Pressable>)) : <Small>No quick replies yet.</Small>}</View> : null}
      <TextInput testID="msg-input" accessibilityLabel={note ? 'Staff note' : 'Message'} multiline maxLength={4000} value={text} placeholder={note ? 'A note only staff see' : 'Message'}
        onChangeText={(v) => { setText(v); if (!note && Date.now() - typed.current > 3000) { typed.current = Date.now(); void m.act(side, 'typing', target).catch(() => undefined); } }}
        style={[type.body, { minHeight: TOUCH, maxHeight: 160, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, backgroundColor: color.white, paddingHorizontal: space.sm, paddingVertical: space.sm, color: color.ink }]} />
      <Wrap>
        {side === 'staff' && !note ? <Button variant="outline" label="Quick" onPress={() => void openQuick()} testID="msg-quick" /> : null}
        {!note && canFile ? (<>
          <Button variant="outline" label="Photo" onPress={() => void photo(true)} disabled={busy} testID="msg-photo" />
          <Button variant="outline" label="Camera" onPress={() => void photo(false)} disabled={busy} testID="msg-camera" />
          <Button variant="outline" label="File" onPress={() => void pdf()} disabled={busy} testID="msg-attach" />
          <Button variant="outline" label={rec ? 'Stop and send' : 'Voice'} onPress={() => void voice()} disabled={busy && !rec} testID="msg-voice" />
        </>) : null}
        <Button label={note ? 'Add note' : 'Send'} onPress={() => void send(text)} busy={busy} disabled={!text.trim()} testID="msg-send" />
      </Wrap>
    </View>
  );
}

function Details({ c, t, base, open }: { c: Msg.Context; t: Msg.Thread; base: string; open: (href: string) => void }) {
  const b = base || '/staff';
  const card = { borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.sm, gap: 4 } as const;
  return (
    <View testID="msg-info" style={{ gap: space.sm }}>
      <Text style={type.h3}>{c.name ?? Msg.KIND_WORDS[t.kind]}</Text>
      {t.assigned ? <View style={card}><Text style={{ fontFamily: font.semi }}>Handed to {t.assigned.name}</Text>{t.assigned.by ? <Small>By {t.assigned.by}</Small> : null}{t.assigned.note ? <Small>{t.assigned.note}</Small> : null}</View> : null}
      {c.kind === 'renter' ? (<>
        {c.texts_stopped ? <Small>This renter stopped our texts.</Small> : null}
        {(c.bookings ?? []).map((k) => (
          <View key={k.number} style={card} testID="msg-booking">
            <Text style={{ fontFamily: font.semi }}>{k.number}</Text><Small>{[k.car, k.status.replace(/_/g, ' ')].filter(Boolean).join(' · ')}</Small>
            <Small>{Msg.clockWhen(k.pickup_at)} to {Msg.clockWhen(k.return_at)}{k.total_cents != null ? ` · $${(k.total_cents / 100).toFixed(2)}` : ''}</Small>
            <Wrap>
              <Button variant="outline" label="Open" onPress={() => open(`${b}/bookings/${encodeURIComponent(k.number)}`)} />
              <Button variant="outline" label="Payment link" onPress={() => open(`${b}/bookings/${encodeURIComponent(k.number)}?tab=money`)} />
              <Button variant="outline" label="Request documents" onPress={() => open(`${b}/bookings/${encodeURIComponent(k.number)}?tab=documents`)} />
            </Wrap>
          </View>))}
        <Button label="Send an offer" onPress={() => open(`${b}/offers/new`)} />
      </>) : null}
      {c.kind === 'lead' ? <View style={card}><Text style={{ fontFamily: font.semi }}>{c.lead_kind ?? 'Lead'}</Text><Small>{[c.status, c.car, c.assigned ? `Claimed by ${c.assigned}` : 'Not claimed'].filter(Boolean).join(' · ')}</Small>
        <Wrap><Button variant="outline" label="Open the lead" onPress={() => open(`${b}/${b === '/admin' ? 'sales-leads' : 'leads'}?lead=${c.id}`)} /><Button label="Send an offer" onPress={() => open(`${b}/offers/new`)} /></Wrap></View> : null}
      {c.kind === 'owner' ? <View style={card}><Text style={{ fontFamily: font.semi }}>Cars</Text>{(c.cars ?? []).map((x) => <Small key={x}>{x}</Small>)}
        <Button variant="outline" label="Open the owner" onPress={() => open(b === '/admin' ? `/admin/owners/${c.id}` : '/staff/owners')} /></View> : null}
      {c.kind === 'chat' ? <View style={card}><Text style={{ fontFamily: font.semi }}>Live chat {c.number}</Text><Small>{[c.status, c.page ? `Started on ${c.page}` : null].filter(Boolean).join(' · ')}</Small>
        <Button variant="ghost" label="Take over, hand back or close" onPress={() => open(`${b}/visitors?view=chat&id=${c.id}`)} /></View> : null}
      {c.kind === 'number' ? <Small>A number we could not match to a renter, owner or lead. {c.opted_out ? 'It stopped our texts.' : ''}</Small> : null}
      {c.kind === 'staff' && t.members ? <View style={card}><Text style={{ fontFamily: font.semi }}>{t.members.length} members</Text>{t.members.map((x) => <Small key={x.id}>{x.name}</Small>)}
        {c.group_kind === 'team' ? <Small>Members come from the staff roles.</Small> : null}</View> : null}
    </View>
  );
}

function usePeople() {
  const m = useMsg();
  const [people, setPeople] = useState<Msg.Person[] | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void m.read<Msg.Person[]>('staff', 'people').then(setPeople, () => setPeople([])); }, []);
  return people;
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
        <Text accessibilityRole="header" style={type.h2}>{title}</Text>
        {children}
        <Button variant="ghost" label="Cancel" onPress={onClose} />
      </ScrollView>
    </Modal>
  );
}

function HandOver({ current, onClose, onSave }: { current: string | null; onClose: () => void; onSave: (to: string | null, note: string) => Promise<void> }) {
  const people = usePeople();
  const [to, setTo] = useState(current ?? '');
  const [note, setNote] = useState('');
  return (
    <Sheet title="Hand over this conversation" onClose={onClose}>
      <Text style={type.label}>To</Text>
      <Wrap><Chip label="Nobody (take it back)" on={!to} onPress={() => setTo('')} />{(people ?? []).map((x) => <Chip key={x.id} label={x.name} on={to === x.id} onPress={() => setTo(x.id)} testID="msg-handover-to" />)}</Wrap>
      <Field label="Note for them (staff only)" value={note} onChangeText={setNote} multiline maxLength={1000} />
      <Button label={to ? 'Hand over' : 'Take it back'} onPress={() => void onSave(to || null, note)} testID="msg-handover-save" />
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
    <Sheet title="New chat" onClose={onClose}>
      <Small>Write to a colleague. Your team groups are already in your list.</Small>
      {people === null ? <Small>Loading</Small> : (<View>
        {people.length > 8 ? <Field label="Find a person" value={q} onChangeText={setQ} autoCorrect={false} testID="msg-find" /> : null}
        {shown.map((x, i) => (
          <Pressable key={x.id} accessibilityRole="button" onPress={() => void go('direct', { to: x.id })} testID="msg-person"
            style={({ pressed }) => ({ minHeight: 48, justifyContent: 'center', borderTopWidth: i ? 1 : 0, borderTopColor: color.line, backgroundColor: pressed ? color.field : undefined })}>
            <Text style={[type.body, { color: color.ink }]}>{x.name}</Text>
          </Pressable>))}
        {!shown.length ? <Small>Nobody matches.</Small> : null}
      </View>)}
      {admin && !group ? <Button label="Make a named group" variant="outline" onPress={() => setGroup(true)} testID="msg-group" /> : null}
      {admin && group ? (<View style={{ gap: space.sm }}>
        <Text style={type.label}>Make a named group</Text>
        <Field label="Group name" value={name} onChangeText={setName} maxLength={80} />
        {(people ?? []).map((x) => <Check key={x.id} label={x.name} on={members.includes(x.id)} onChange={(v) => setMembers(v ? [...members, x.id] : members.filter((y) => y !== x.id))} />)}
        <Button label="Make the group" disabled={!name.trim()} onPress={() => void go('group_create', { name, members })} />
      </View>) : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </Sheet>
  );
}
