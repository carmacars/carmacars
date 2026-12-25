// Mirrors features/calls/adapter.ts and livekit-adapter.ts: the call page's media session on the company's own media server
// (LiveKit), through @livekit/react-native (WebRTC on the phone). The ticket comes from the website's own token route
// (people.callToken). Audio of the others plays by itself; video is drawn by the tiles (VideoTrack with trackRef()).
import { AudioSession, registerGlobals } from '@livekit/react-native';
import { Room, RoomEvent, Track, type Participant, type TrackPublication } from 'livekit-client';

export type CallRole = 'presenter' | 'host' | 'member' | 'guest';
export interface Ticket { provider: 'livekit' | 'fake' | 'off'; url: string | null; token: string | null; room: string; identity: string; name: string; role: CallRole }
export interface Person { identity: string; name: string; role: CallRole; local: boolean; mic: boolean; cam: boolean; screen: boolean; speaking: boolean }
export type CallMsg = { t: 'slide'; i: number } | { t: 'ask' } | { t: 'chat'; id: string; text: string; at: number } | { t: 'hand'; up: boolean };
export interface Received { from: string; name: string; msg: CallMsg }
export interface TrackRef { participant: Participant; publication: TrackPublication; source: Track.Source }
export interface MediaSession {
  connect(): Promise<void>; disconnect(): void;
  setMic(on: boolean): Promise<void>; setCam(on: boolean): Promise<void>; setScreen(on: boolean): Promise<void>;
  send(m: CallMsg): void; people(): Person[];
  /** the person's camera (or screen) to draw; null when there is none */
  trackRef(identity: string, source: 'camera' | 'screen'): TrackRef | null;
  onChange(f: () => void): void; onMessage(f: (r: Received) => void): void; onEnded(f: (why: string) => void): void;
}

/** adapter.ts parseMsg: a message from the channel, checked; anything else is dropped. */
export function parseMsg(raw: unknown): CallMsg | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object') return null;
  if (m.t === 'slide' && Number.isInteger(m.i) && (m.i as number) >= 0 && (m.i as number) < 200) return { t: 'slide', i: m.i as number };
  if (m.t === 'ask') return { t: 'ask' };
  if (m.t === 'hand' && typeof m.up === 'boolean') return { t: 'hand', up: m.up };
  if (m.t === 'chat' && typeof m.id === 'string' && /^[\w-]{4,40}$/.test(m.id) && typeof m.text === 'string' && m.text.trim() && typeof m.at === 'number') return { t: 'chat', id: m.id, text: m.text.trim().slice(0, 500), at: m.at };
  return null;
}
export const acceptSlide = (fromRole: CallRole | undefined, m: CallMsg): boolean => m.t === 'slide' && fromRole === 'presenter';
export function orderPeople(p: Person[]): Person[] {
  const rank = (x: Person) => (x.screen ? 0 : x.role === 'presenter' || x.role === 'host' ? 1 : x.local ? 3 : 2);
  return [...p].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

let globals = false;
const roleOf = (p: Participant, fallback: CallRole): CallRole => {
  try { const r = (JSON.parse(p.metadata || '{}') as { role?: CallRole }).role; return r ?? fallback; } catch { return fallback; }
};

function livekitSession(t: Ticket): MediaSession {
  if (!globals) { registerGlobals(); globals = true; }
  const room = new Room({ adaptiveStream: true, dynacast: true, publishDefaults: { simulcast: true } });
  let change: () => void = () => {};
  let message: (r: Received) => void = () => {};
  let ended: (why: string) => void = () => {};
  const person = (p: Participant, local: boolean): Person => ({
    identity: p.identity, name: p.name || p.identity, role: roleOf(p, local ? t.role : 'member'), local,
    mic: p.isMicrophoneEnabled, cam: p.isCameraEnabled, screen: p.isScreenShareEnabled, speaking: p.isSpeaking });
  const ping = () => change();
  room.on(RoomEvent.ParticipantConnected, ping).on(RoomEvent.ParticipantDisconnected, ping).on(RoomEvent.TrackMuted, ping).on(RoomEvent.TrackUnmuted, ping)
    .on(RoomEvent.LocalTrackPublished, ping).on(RoomEvent.LocalTrackUnpublished, ping).on(RoomEvent.ActiveSpeakersChanged, ping).on(RoomEvent.TrackUnsubscribed, ping)
    .on(RoomEvent.TrackSubscribed, ping).on(RoomEvent.ParticipantMetadataChanged, ping)
    .on(RoomEvent.DataReceived, (payload: Uint8Array, p?: Participant) => {
      if (!p) return;
      let raw: unknown = null;
      try { raw = JSON.parse(new TextDecoder().decode(payload)); } catch { return; }
      const m = parseMsg(raw);
      if (m) message({ from: p.identity, name: p.name || p.identity, msg: m });
    })
    .on(RoomEvent.Disconnected, (reason?: unknown) => { void AudioSession.stopAudioSession(); ended(String(reason ?? 'disconnected')); });
  return {
    async connect() {
      await AudioSession.startAudioSession();
      await room.connect(t.url!, t.token!, { autoSubscribe: true });
      change();
    },
    disconnect() { void room.disconnect(); },
    async setMic(on) { await room.localParticipant.setMicrophoneEnabled(on); change(); },
    async setCam(on) { await room.localParticipant.setCameraEnabled(on); change(); },
    async setScreen(on) { await room.localParticipant.setScreenShareEnabled(on, { audio: true }); change(); },
    send(m: CallMsg) { void room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(m)), { reliable: true }); },
    people: () => [person(room.localParticipant, true), ...[...room.remoteParticipants.values()].map((p) => person(p, false))],
    trackRef(identity, source) {
      const p: Participant | undefined = identity === room.localParticipant.identity ? room.localParticipant : room.remoteParticipants.get(identity);
      const src = source === 'screen' ? Track.Source.ScreenShare : Track.Source.Camera;
      const pub = p?.getTrackPublication(src);
      return p && pub?.track && !pub.isMuted ? { participant: p, publication: pub, source: src } : null;
    },
    onChange(f) { change = f; },
    onMessage(f) { message = f; },
    onEnded(f) { ended = f; },
  };
}

/** The session for the ticket the server gave. */
export async function openSession(t: Ticket): Promise<MediaSession> {
  if (t.provider === 'livekit') return livekitSession(t);
  throw new Error('Calls in the site are off: use the outside call link');
}
