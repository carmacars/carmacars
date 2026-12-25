import { useEffect, useState } from 'react';
import { File, Paths } from 'expo-file-system';
import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import type { ClientComp } from '../types';
import { readPicked, useCall, wire } from '../booking/parts';

// REQ-953 (7591): the Camera tab's shots kept on this phone until they are sent (the website's features/field/queue.ts, which
// keeps them in the browser). Each photo is a file of the app, never in the camera roll; the list beside them survives a closed
// app. They go up one at a time, by themselves, when there is a connection, and only while the person who took them is signed
// in. A booking's shot stays listed once sent until its check-in or check-out is saved.
export interface Shot { id: string; by: string; booking: string | null; number: string | null; kind: 'pickup' | 'return'; angle: string; at: string; sent?: { bucket: string; path: string }; /** refused by the server: not tried again by itself */ refused?: string }
type Fn = ReturnType<typeof useCall>['fn'];

let shots: Shot[] = [];
let me: string | null = null;
let call: Fn | null = null;
let loading: Promise<void> | null = null;
let running = false;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
const listFile = () => new File(Paths.document, 'camera-queue.json');
const photoFile = (id: string) => new File(Paths.document, `camera-${id}.jpg`);
const remove = (id: string) => { try { const f = photoFile(id); if (f.exists) f.delete(); } catch { /* gone already */ } };
async function keep() { try { const f = listFile(); if (!f.exists) f.create(); await f.write(JSON.stringify(shots)); } catch { /* storage full: the shots last until the app closes */ } }
function load(): Promise<void> {
  loading ??= (async () => {
    try { const f = listFile(); if (f.exists) { const was = JSON.parse(await f.text()) as Shot[]; shots = [...was.filter((x) => !shots.some((y) => y.id === x.id)), ...shots]; emit(); } } catch { /* nothing kept */ }
  })();
  return loading;
}

/** Keeps one photo just taken, then sends it when it can. False: it could not be kept (the phone is full). */
export async function addShot(uri: string, s: Omit<Shot, 'id' | 'by' | 'at'>): Promise<boolean> {
  if (!me) return false;
  await load();
  const shot: Shot = { ...s, id: randomUUID(), by: me, at: new Date().toISOString() };
  try { await new File(uri).copy(photoFile(shot.id)); } catch { return false; }
  shots = [...shots, shot];
  emit(); await keep(); void run();
  return true;
}
export async function dropShots(ids: string[]) {
  shots = shots.filter((x) => !ids.includes(x.id));
  ids.forEach(remove);
  emit(); await keep();
}

async function run() {
  if (running || !call) return;
  running = true;
  try {
    for (;;) {
      const x = shots.find((s) => s.by === me && !s.sent && !s.refused);
      if (!x || !call) break;
      const file = await readPicked(photoFile(x.id).uri, 'photo.jpg');
      if (!file) { x.refused = 'The photo could not be read.'; emit(); await keep(); continue; }
      const r = (await call('booking.handoverPhoto', { scope: x.booking ? 'one-screen' : 'field-tray', id: x.booking ?? x.id, angle: x.angle, by: x.by, taken_at: x.at, file: wire(file) })) as { ok: boolean; code?: string; message?: string; bucket?: string; path?: string };
      if (r.ok && x.booking && r.path) { x.sent = { bucket: r.bucket ?? 'condition-photos', path: r.path }; remove(x.id); }
      else if (r.ok) { shots = shots.filter((s) => s.id !== x.id); remove(x.id); }
      // an answer with a code is the line itself (no connection, a busy server, somebody else signed in): this run stops and the next one tries again
      else if (r.code) break;
      else x.refused = r.message ?? 'The photo was refused.';
      emit(); await keep();
    }
  } finally { running = false; }
}

/** The shots of the person signed in: waiting, refused and (a booking's) sent. */
export function useShots(): Shot[] {
  const [, tick] = useState(0);
  useEffect(() => { const l = () => tick((n) => n + 1); listeners.add(l); void load().then(l); return () => { listeners.delete(l); }; }, []);
  return shots.filter((x) => x.by === me);
}

/** The field layout's part (web: QueueRunner in features/field/queue.ts): on any field page, sends what was left on this phone. */
export const QueueRunner: ClientComp<{ me: string }> = ({ p }) => {
  const { fn } = useCall();
  useEffect(() => { call = fn; });
  useEffect(() => {
    me = p.me;
    void load().then(() => { for (const x of shots) if (x.by === me) delete x.refused; emit(); void run(); });
    const net = NetInfo.addEventListener((s) => { if (s.isConnected !== false) void run(); });
    const again = setInterval(() => void run(), 20_000);
    return () => { net(); clearInterval(again); };
  }, [p.me]);
  return null;
};
