import { router } from 'expo-router';
import { Settings, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { captureScreen } from 'react-native-view-shot';
import { API_URL, fileBlob } from '@/native';
import { screenHref } from '@/logic/links';
import { hereNow, notes, wrong } from '@/ui/problem';
import type { createClient } from '@/api/client';
import type { MobileSession } from '@/shared';

// REQ-1281: the crash check on the iPhone Simulator (scripts/sim-tour.mjs). Only a build whose site is the local one can
// run it (never a store build): the app signs in as the test person the script made, then opens the screens the script
// names, one after the other, and sends back the links each page holds. The script sees the app close, and on which screen.
// Android has no launch settings: there a build for the local site always asks the script (scripts/android-widgets.mjs).
const ANDROID: Record<string, string> = { tourUrl: 'http://localhost:4602', tourEmail: 'widget.admin@example.test', tourPassword: 'local', tourUpload: '1' };
const setting = (k: string): string | null => { const v: unknown = Platform.OS === 'ios' ? Settings.get(k) : Platform.OS === 'android' ? ANDROID[k] : null; return typeof v === 'string' && v ? v : null; };
export const tourAt = (): string | null => (/^http:\/\/localhost[:/]/.test(API_URL) ? setting('tourUrl') : null);

export async function runTour(url: string, api: ReturnType<typeof createClient>, signedIn: (s: MobileSession) => Promise<unknown>): Promise<void> {
  const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
  // a page is looked at once nothing it asked for is still on its way (a Simulator on a small Mac takes seconds), 25 s at most
  const inner = globalThis.fetch; let open = 0;
  globalThis.fetch = ((...a: Parameters<typeof fetch>) => { open++; return inner(...a).finally(() => { open--; }); }) as typeof fetch;
  const settled = async () => { for (let quiet = 0, t = 0; quiet < 4 && t < 100; t++) { await wait(250); quiet = open ? 0 : quiet + 1; } };
  const ask = async (body: unknown): Promise<{ path?: string; done?: boolean; hold?: boolean; where?: boolean }> => (await inner(`${url}/next`, { method: 'POST', body: JSON.stringify({ ...(body as object), wrong: wrong.splice(0), notes: notes.splice(0) }) })).json() as Promise<{ path?: string; hold?: boolean; where?: boolean }>;
  const email = setting('tourEmail'); const password = setting('tourPassword');
  let note = 'signed out';
  if (email && password) {
    let r = await api.call('auth.signIn', { body: { email, password } });
    for (let i = 0; !r.ok && i < 4; i++) { await wait(5000); r = await api.call('auth.signIn', { body: { email, password } }); }
    if (r.ok) note = await signedIn(r.data).then(() => 'signed in', (e: unknown) => `signed in, not kept: ${String(e)}`); else note = `no sign-in: ${r.message}`;
  }
  // REQ-1321: one real picture leaves the app the way a field photo does; the script's site says what arrived (widget-site.mjs)
  if (setting('tourUpload')) {
    const r = await captureScreen({ format: 'jpg', quality: 0.8, result: 'tmpfile' }).then((uri) => api.upload('field.photo', { id: 'upload-check' }, { uri, name: 'upload check.jpg', type: 'image/jpeg' }, { shot: 'front', seq: '1' }), (e: unknown) => ({ ok: false as const, message: `no picture: ${String(e)}` }));
    note += r.ok ? ', a photo was sent' : `, a photo was NOT sent: ${r.message}`;
    // and the way a licence, a selfie or an insurance proof goes: the file itself, to a one-time link
    note += await captureScreen({ format: 'jpg', quality: 0.8, result: 'tmpfile' }).then(async (u) => fetch(`${API_URL}/put-check`, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: await fileBlob(u.startsWith('/') ? `file://${u}` : u) }))
      .then((x) => `, a licence picture was answered ${x.status}`, (e: unknown) => `, a licence picture was NOT sent: ${String(e)}`);
  }
  // scripts/sim-taps.mjs: the phone's own question about alerts, which the script's finger answers
  if (setting('tourAlerts')) void Notifications.requestPermissionsAsync().catch(() => undefined);
  let links: string[] = [];
  let last = '';
  for (;;) {
    const n = await ask({ note, links });
    // scripts/sim-devices.mjs: a finger is at work on this screen, or the script asks which screen is in front
    if (n.hold) continue;
    if (n.where) { note = `at ${hereNow()}`; links = []; continue; }
    if (!n.path) return;
    const app = n.path.startsWith('app:') ? n.path.slice(4) : null;
    links = [];
    if (app) router.push(app as never);
    // the same page with another tab or filter opens in place, as a tap on it does
    else if (last.split('?')[0] === n.path.split('?')[0]) router.setParams({ path: n.path });
    else router.push(screenHref(n.path) as never);
    last = n.path;
    if (!app) {
      const d = await api.call('screen', { query: { path: n.path } });
      links = [...new Set([...JSON.stringify(d).matchAll(/"(?:href|to|url)":"(\/[^"]*)"/g)].map((m) => m[1]!))];
    }
    await wait(1200); await settled();
    note = 'shown';
  }
}
