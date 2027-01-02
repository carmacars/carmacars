// Mirrors features/calls/CallRoom.tsx: the lobby, the call (video tiles, microphone, camera and screen share, raise hand,
// chat, the deck in sync with the presenter, the people and, for Admin, who is in, who left and who has not joined) and the
// end screen. The ticket, the attendance (join, a heartbeat every 30 s, leave) and the live list come from the website's own
// routes (people.callToken, people.callPresence, people.callLive); the media is LiveKit on the phone (callSession.ts).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Linking, Switch, Text, View } from 'react-native';
import { VideoTrack } from '@livekit/react-native';
import { Appear, Button, Card, Field, H3, Notice, Row, Small } from '@/ui/kit';
import { color, font, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Choice, usePeopleFn } from './bits';

import { acceptSlide, openSession, orderPeople, type CallMsg, type MediaSession, type Person, type Ticket } from './callSession';

interface DeckSlide { key: string; title: string; points: Array<{ label: string; value: string }>; lines: string[] }
interface Chat { id: string; from: string; name: string; text: string; at: number }
interface Live { in: Array<{ identity: string; name: string; role: string; since: string }>; left: Array<{ identity: string; name: string; minutes: number }>; not_joined: Array<{ user_id: string; name: string }> }
type Tab = 'deck' | 'chat' | 'people' | 'side';

export const CallRoom: ClientComp<{ join: { as?: Record<string, unknown>; guest?: boolean; meetGuest?: boolean }; title: string; slides?: DeckSlide[]; sideTitle?: string; live?: boolean; fallbackUrl?: string | null; leaveHref: string; side?: ReactNode }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const slides = p.slides;
  const n = slides?.length ?? 0;
  const hasSide = !!p.side;
  const [phase, setPhase] = useState<'lobby' | 'joining' | 'in' | 'left'>('lobby');
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [me, setMe] = useState<Ticket | null>(null);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [screen, setScreen] = useState(false);
  const [hands, setHands] = useState<Record<string, boolean>>({});
  const [chat, setChat] = useState<Chat[]>([]);
  const [unread, setUnread] = useState(0);
  const [tab, setTab] = useState<Tab>(n ? 'deck' : hasSide ? 'side' : 'chat');
  const [presenterSlide, setPresenterSlide] = useState(0);
  const [mySlide, setMySlide] = useState(0);
  const [follow, setFollow] = useState(true);
  const [text, setText] = useState('');
  const [liveList, setLiveList] = useState<Live | null>(null);
  const [session, setSession] = useState<MediaSession | null>(null);
  const s = useRef<MediaSession | null>(null);
  const meRole = useRef<Person['role'] | null>(null);
  const mySlideRef = useRef(0);
  const tabRef = useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  useEffect(() => { mySlideRef.current = mySlide; }, [mySlide]);
  const presenting = me?.role === 'presenter';
  const shown = follow && !presenting ? presenterSlide : mySlide;
  const outside = useMemo(() => p.fallbackUrl ?? null, [p.fallbackUrl]);
  const body = useMemo(() => JSON.stringify(p.join), [p.join]);
  const presence = useCallback((event: 'joined' | 'seen' | 'left') => { void fn('callPresence', { ...JSON.parse(body), event }).catch(() => undefined); }, [body]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMsg = (from: string, name: string, m: CallMsg, fromRole: Person['role'] | undefined) => {
    if (m.t === 'slide' && acceptSlide(fromRole, m)) setPresenterSlide(m.i);
    if (m.t === 'ask' && s.current && meRole.current === 'presenter') s.current.send({ t: 'slide', i: mySlideRef.current });
    if (m.t === 'hand') setHands((h) => ({ ...h, [from]: m.up }));
    if (m.t === 'chat') { setChat((c) => (c.some((x) => x.id === m.id) ? c : [...c, { id: m.id, from, name, text: m.text, at: m.at }].slice(-200))); if (tabRef.current !== 'chat') setUnread((u) => u + 1); }
  };
  async function start() {
    setPhase('joining'); setError(null);
    try {
      const r = await fn<Ticket>('callToken', JSON.parse(body));
      if (!r.ok) throw new Error(r.message || 'The call could not be opened');
      const t = r.data;
      if (t.provider === 'off') throw new Error('The call in the site is off right now. Use the outside call link.');
      const sess = await openSession(t);
      s.current = sess; meRole.current = t.role; setMe(t); setSession(sess);
      sess.onChange(() => setPeople(orderPeople(sess.people())));
      sess.onMessage((rcv) => onMsg(rcv.from, rcv.name, rcv.msg, sess.people().find((x) => x.identity === rcv.from)?.role));
      sess.onEnded(() => { setPhase('left'); presence('left'); });
      await sess.connect();
      await sess.setMic(mic).catch(() => setMic(false));
      await sess.setCam(cam).catch(() => setCam(false));
      setPeople(orderPeople(sess.people()));
      setPhase('in');
      presence('joined');
      if (t.role !== 'presenter') sess.send({ t: 'ask' }); else sess.send({ t: 'slide', i: mySlideRef.current });
    } catch (e) { setError((e as Error).message); setPhase('lobby'); }
  }
  function leave() { s.current?.disconnect(); s.current = null; setSession(null); setPhase('left'); presence('left'); }

  // the heartbeat; the presenter repeats the slide for whoever came in late; leaving the screen leaves the call
  useEffect(() => {
    if (phase !== 'in') return;
    const hb = setInterval(() => presence('seen'), 30_000);
    const rep = setInterval(() => { if (meRole.current === 'presenter') s.current?.send({ t: 'slide', i: mySlideRef.current }); }, 8_000);
    return () => { clearInterval(hb); clearInterval(rep); };
  }, [phase, presence]);
  useEffect(() => () => { if (s.current) { s.current.disconnect(); presence('left'); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Admin: who is in now, who left, who has not joined
  useEffect(() => {
    if (!p.live || phase !== 'in' || !me) return;
    let stop = false;
    const load = () => void fn<Live>('callLive', { room: me.room }).then((r) => { if (!stop && r.ok && Array.isArray(r.data.in)) setLiveList(r.data); }).catch(() => undefined);
    load();
    const i = setInterval(load, 10_000);
    return () => { stop = true; clearInterval(i); };
  }, [p.live, phase, me]); // eslint-disable-line react-hooks/exhaustive-deps
  function go(i: number) {
    const j = Math.max(0, Math.min(n - 1, i));
    setMySlide(j);
    if (presenting) { setPresenterSlide(j); s.current?.send({ t: 'slide', i: j }); } else setFollow(false);
  }
  async function toggle(kind: 'mic' | 'cam' | 'screen') {
    const sess = s.current; if (!sess) return;
    try {
      if (kind === 'mic') { await sess.setMic(!mic); setMic(!mic); }
      if (kind === 'cam') { await sess.setCam(!cam); setCam(!cam); }
      if (kind === 'screen') { await sess.setScreen(!screen); setScreen(!screen); }
    } catch (e) { setError(kind === 'screen' ? 'Screen sharing was not allowed.' : `The ${kind === 'mic' ? 'microphone' : 'camera'} is not available: ${(e as Error).message}`); }
  }
  function hand() { if (!me) return; const up = !hands[me.identity]; setHands((h) => ({ ...h, [me.identity]: up })); s.current?.send({ t: 'hand', up }); }
  function say() {
    const v = text.trim().slice(0, 500); if (!v || !me) return;
    const m: Chat = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, from: me.identity, name: me.name, text: v, at: Date.now() };
    setChat((c) => [...c, m]); s.current?.send({ t: 'chat', id: m.id, text: m.text, at: m.at }); setText('');
  }

  if (phase === 'left') return (
    <Card testID="call-left"><H3>You left the call</H3>
      <Row><Button label="Join again" onPress={() => setPhase('lobby')} testID="call-rejoin" /><Button label="Back" variant="outline" onPress={() => ctx.open(p.leaveHref)} /></Row></Card>);
  if (phase !== 'in') return (
    <Card testID="call-lobby">
      <H3>{p.title}</H3>
      <Small style={{ marginVertical: space.sm }}>Your camera and microphone open when you join. You can turn either off at any time.</Small>
      <Row style={{ justifyContent: 'space-between', minHeight: 44, marginBottom: space.sm }}><Text style={type.body}>Microphone on</Text><Switch style={{ alignSelf: 'center' }} value={mic} onValueChange={setMic} trackColor={{ true: color.red }} thumbColor={color.white} testID="call-lobby-mic" accessibilityLabel="Microphone on" /></Row>
      <Row style={{ justifyContent: 'space-between', minHeight: 44, marginBottom: space.sm }}><Text style={type.body}>Camera on</Text><Switch style={{ alignSelf: 'center' }} value={cam} onValueChange={setCam} trackColor={{ true: color.red }} thumbColor={color.white} testID="call-lobby-cam" accessibilityLabel="Camera on" /></Row>
      {error ? <View testID="call-error"><Notice tone="bad">{error}</Notice></View> : null}
      <Button label={phase === 'joining' ? 'Joining...' : 'Join the call'} onPress={() => void start()} busy={phase === 'joining'} testID="call-join" />
      {outside ? <Button label="Use the outside call link" variant="outline" testID="call-fallback" onPress={() => void Linking.openURL(outside)} /> : null}
    </Card>);

  const slide = slides?.[shown];
  const raised = people.filter((x) => hands[x.identity]);
  const tabs: Array<{ v: Tab; l: string }> = [
    ...(n ? [{ v: 'deck' as Tab, l: 'Slides' }] : []), ...(hasSide ? [{ v: 'side' as Tab, l: p.sideTitle ?? 'Details' }] : []),
    { v: 'chat', l: `Chat${unread ? ` (${unread})` : ''}` }, { v: 'people', l: `People (${people.length})${raised.length ? `, ${raised.length} hand${raised.length > 1 ? 's' : ''}` : ''}` }];
  return (
    <View testID="call-room">
      <View testID="call-tiles">
        {people.map((x) => <Appear key={x.identity}><Tile p={x} session={session} hand={!!hands[x.identity]} /></Appear>)}
      </View>
      {error ? <Notice tone="warn">{error}</Notice> : null}
      <Row style={{ flexWrap: 'wrap', marginBottom: space.md }} >
        <Button label={mic ? 'Mute' : 'Unmute'} variant={mic ? 'outline' : 'primary'} onPress={() => void toggle('mic')} testID="call-mic" />
        <Button label={cam ? 'Camera off' : 'Camera on'} variant={cam ? 'outline' : 'primary'} onPress={() => void toggle('cam')} testID="call-cam" />
        <Button label={screen ? 'Stop sharing' : 'Share screen'} variant="outline" onPress={() => void toggle('screen')} testID="call-screen" />
        <Button label={me && hands[me.identity] ? 'Lower hand' : 'Raise hand'} variant="outline" onPress={hand} testID="call-hand" />
        <Button label="Leave" variant="danger" onPress={leave} testID="call-leave" />
      </Row>
      <Choice value={tab} options={tabs} onChange={(t) => { setTab(t); if (t === 'chat') setUnread(0); }} />
      {tab === 'deck' && slide ? (
        <View testID="call-deck">
          <Small>Slide {shown + 1} of {n}{presenting ? ': everyone sees this one' : follow ? ': following the presenter' : ''}</Small>
          <H3>{slide.title}</H3>
          {slide.points.map((x) => <View key={x.label} style={{ marginBottom: space.xs }}><Small>{x.label}</Small><Text style={type.body}>{x.value}</Text></View>)}
          {slide.lines.map((l) => <Text key={l} style={type.body}>• {l}</Text>)}
          <Row style={{ flexWrap: 'wrap', marginTop: space.sm }}>
            <Button label="Previous" variant="outline" onPress={() => go(shown - 1)} disabled={shown === 0} hint={shown === 0 ? 'This is the first slide' : undefined} testID="call-slide-prev" />
            <Button label="Next" variant={presenting ? 'primary' : 'ghost'} onPress={() => go(shown + 1)} disabled={shown >= n - 1} hint={shown >= n - 1 ? 'This is the last slide' : undefined} testID="call-slide-next" />
            {!presenting && !follow ? <Button label="Back to the presenter" variant="outline" onPress={() => setFollow(true)} testID="call-slide-follow" /> : null}
          </Row>
        </View>) : null}
      {tab === 'side' ? <View>{p.side}</View> : null}
      {tab === 'chat' ? (
        <View testID="call-chat">
          {chat.map((c) => <Text key={c.id} accessibilityLiveRegion="polite" style={type.body}><Text style={{ fontFamily: font.semi }}>{c.from === me?.identity ? 'You' : c.name}</Text> {c.text}</Text>)}
          {!chat.length ? <Small>Messages here go to everyone in the call and are not kept after it.</Small> : null}
          <Field label="Message" placeholder="Write to everyone" value={text} onChangeText={setText} maxLength={500} autoComplete="off" testID="call-chat-input" onSubmitEditing={say} />
          <Button label="Send" onPress={say} testID="call-chat-send" />
        </View>) : null}
      {tab === 'people' ? (
        <View testID="call-people">
          {people.map((x) => <View key={x.identity} style={{ marginBottom: space.xs }}><Text style={type.body}>{x.local ? `${x.name} (you)` : x.name}</Text>
            <Small>{x.role === 'presenter' ? 'Presenter' : x.role === 'host' ? 'Interviewer' : x.role === 'guest' ? 'Candidate' : ''}{hands[x.identity] ? ' · hand raised' : ''}{x.mic ? '' : ' · muted'}</Small></View>)}
          {p.live && liveList ? (
            <View testID="call-live" style={{ marginTop: space.sm }}>
              <Text style={type.small}><Text style={{ fontFamily: font.semi }}>In the call now ({liveList.in.length})</Text>: recorded as there by itself.</Text>
              {liveList.left.length > 0 ? <Text style={type.small}><Text style={{ fontFamily: font.semi }}>Left</Text>: {liveList.left.map((x) => `${x.name} (${x.minutes} min)`).join(', ')}</Text> : null}
              {liveList.not_joined.length > 0 ? <Text testID="call-not-joined" style={type.small}><Text style={{ fontFamily: font.semi }}>Not joined yet ({liveList.not_joined.length})</Text>: {liveList.not_joined.map((x) => x.name).join(', ')}</Text> : null}
            </View>) : null}
        </View>) : null}
    </View>
  );
};

function Tile({ p, session, hand }: { p: Person; session: MediaSession | null; hand: boolean }) {
  const ref = session && (p.cam || p.screen) ? session.trackRef(p.identity, p.screen ? 'screen' : 'camera') : null;
  const initials = p.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <View testID={`call-tile-${p.local ? 'me' : p.identity}`} style={{ backgroundColor: color.black, borderRadius: radius.md, aspectRatio: 16 / 9, marginBottom: space.sm, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: p.speaking ? 3 : 0, borderColor: color.red }}>
      {ref ? <VideoTrack trackRef={ref as never} objectFit={p.screen ? 'contain' : 'cover'} mirror={p.local && !p.screen} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} />
        : <Text accessibilityElementsHidden style={[type.h2, { color: color.white, marginTop: 0 }]}>{initials}</Text>}
      <Text style={[type.small, { color: color.white, position: 'absolute', left: space.sm, bottom: space.xs }]}>{p.local ? 'You' : p.name}{p.mic ? '' : ' (muted)'}{hand ? ' (hand up)' : ''}</Text>
    </View>
  );
}
