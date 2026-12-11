import { File, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { addSeen, claimMemory, type GameKind, type GameMemory } from '@/logic/book/web';

// What this phone remembers about the discount games (the website keeps it in localStorage cc_game, GameGate.tsx): the
// wait after a claim, the games seen in this round, the code won here; and this install's visitor id (the website's
// visitorId). "No thanks" lasts while the app is open (the website's sessionStorage). The server decides the rest.
type Stored = GameMemory & { vid?: string };
const file = () => new File(Paths.document, 'game-memory.json');
let cache: Stored | null = null;
let closed = false;
/** this app session's id (the website's sessionId) */
export const SESSION = Crypto.randomUUID();

export async function memory(): Promise<Stored> {
  if (cache) return cache;
  try { const f = file(); cache = f.exists ? (JSON.parse(await f.text()) as Stored) : {}; } catch { cache = {}; }
  return cache;
}
export async function remember(m: Partial<Stored>): Promise<void> {
  cache = { ...(await memory()), ...m };
  try { const f = file(); if (!f.exists) f.create(); await f.write(JSON.stringify(cache)); } catch { /* storage full: the server still checks */ }
}
export async function visitorId(): Promise<string> {
  const m = await memory();
  if (m.vid) return m.vid;
  const vid = Crypto.randomUUID();
  await remember({ vid });
  return vid;
}
export const rememberSeen = async (g: GameKind) => remember({ seen: addSeen((await memory()).seen, g), last: g });
export const rememberClaim = (againAfter?: string | null, extra: Partial<GameMemory> = {}) => remember({ ...claimMemory(againAfter, Date.now()), ...extra });
export const wasClosed = () => closed;
export const markClosed = () => { closed = true; };
