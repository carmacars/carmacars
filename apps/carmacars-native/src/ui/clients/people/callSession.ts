// Mirrors features/calls/adapter.ts: what the call page needs from the media session. The app has no WebRTC package
// (no livekit-client or react-native-webrtc), so openSession cannot connect yet: adding the package means writing it here.
export type CallRole = 'presenter' | 'host' | 'member' | 'guest';
export interface Ticket { provider: 'livekit' | 'fake' | 'off'; url: string | null; token: string | null; room: string; identity: string; name: string; role: CallRole }
export interface Person { identity: string; name: string; role: CallRole; local: boolean; mic: boolean; cam: boolean; screen: boolean; speaking: boolean }
export type CallMsg = { t: 'slide'; i: number } | { t: 'ask' } | { t: 'chat'; id: string; text: string; at: number } | { t: 'hand'; up: boolean };
export interface Received { from: string; name: string; msg: CallMsg }
export interface MediaSession {
  connect(): Promise<void>; disconnect(): void;
  setMic(on: boolean): Promise<void>; setCam(on: boolean): Promise<void>; setScreen(on: boolean): Promise<void>;
  send(m: CallMsg): void; people(): Person[];
  onChange(f: () => void): void; onMessage(f: (r: Received) => void): void; onEnded(f: (why: string) => void): void;
}
export const acceptSlide = (fromRole: CallRole | undefined, m: CallMsg): boolean => m.t === 'slide' && fromRole === 'presenter';
export function orderPeople(p: Person[]): Person[] {
  const rank = (x: Person) => (x.screen ? 0 : x.role === 'presenter' || x.role === 'host' ? 1 : x.local ? 3 : 2);
  return [...p].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
export async function openSession(_t: Ticket): Promise<MediaSession> {
  throw new Error('Video calls in the app need a call package that is not installed yet. Use the outside call link or the website.');
}
