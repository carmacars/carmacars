import { router } from 'expo-router';
import { Settings, Platform } from 'react-native';
import { API_URL } from '@/native';
import { screenHref } from '@/logic/links';
import type { createClient } from '@/api/client';
import type { MobileSession } from '@/shared';

// REQ-1281: the crash check on the iPhone Simulator (scripts/sim-tour.mjs). Only a build whose site is the local one can
// run it (never a store build): the app signs in as the test person the script made, then opens the screens the script
// names, one after the other, and sends back the links each page holds. The script sees the app close, and on which screen.
const setting = (k: string): string | null => { const v = Platform.OS === 'ios' ? Settings.get(k) : null; return typeof v === 'string' && v ? v : null; };
export const tourAt = (): string | null => (/^http:\/\/localhost[:/]/.test(API_URL) ? setting('tourUrl') : null);

export async function runTour(url: string, api: ReturnType<typeof createClient>, signedIn: (s: MobileSession) => Promise<unknown>): Promise<void> {
  const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
  const ask = async (body: unknown): Promise<{ path?: string; done?: boolean }> => (await fetch(`${url}/next`, { method: 'POST', body: JSON.stringify(body) })).json() as Promise<{ path?: string }>;
  const email = setting('tourEmail'); const password = setting('tourPassword');
  let note = 'signed out';
  if (email && password) {
    const r = await api.call('auth.signIn', { body: { email, password } });
    if (r.ok) note = await signedIn(r.data).then(() => 'signed in', (e: unknown) => `signed in, not kept: ${String(e)}`); else note = `no sign-in: ${r.message}`;
  }
  let links: string[] = [];
  let last = '';
  for (;;) {
    const n = await ask({ note, links });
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
    await wait(3500);
    note = 'shown';
  }
}
