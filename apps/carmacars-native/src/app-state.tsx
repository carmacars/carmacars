import { publicRead, tooOld } from '@/logic/renew';
import { draftsAs, wipeDrafts } from '@/ui/drafts';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import * as Notifications from 'expo-notifications';
import { AppState as PhoneState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useRouter } from 'expo-router';
import { createClient, type Client, type Result } from '@/api/client';
import { DEMOS, STATE_MS, type AppConfig, type Me, type MobileSession, type Portal, type RouteId } from '@/shared';
import { API_URL, APP_VERSION, canLock, deviceSecure, getFlag, openSite, PLATFORM, readFile, sessionStore, setFlag, SITE_HOSTS, unlockWithDevice } from '@/native';
import { LOCK_FLAG, onBackground, onForeground, onUnlocked, type LockState } from '@/logic/lock';
import { ownMessages, targetFor } from '@/logic/links';
import { homeTab } from '@/logic/roles';
import { packSnapshot, readSnapshot } from '@/logic/snapshot';
import { forgetPushOnSignOut, keepPushOn, watchPush } from '@/push';
import { setQuiet } from '@/push/quiet';
import { saved } from '@/saved';
import { photosAs, sendWaitingPhotos } from '@/photo-queue';
import { unreached } from '@/logic/saved';
import { failed, wentThrough, worked } from '@/logic/acted';
import { setLocationClient, stopAll as stopLocation, sync as syncLocation } from '@/location';

// What every screen shares: the API client, who is signed in and what they hold, whether the server can be reached,
// and the app lock. One provider at the root (app/_layout.tsx).
interface Value {
  api: Client;
  ready: boolean;
  config: AppConfig | null;
  session: MobileSession | null;
  me: Me | null;
  /** false: the phone has no connection, or the last call did not reach the server (the offline banner) */
  online: boolean;
  locked: boolean;
  lockEnabled: boolean;
  lockAvailable: boolean;
  /** Keeps a session a sign-in route gave and loads the account. */
  signedIn(s: MobileSession): Promise<Me | null>;
  signOut(): Promise<void>;
  reloadMe(): Promise<Me | null>;
  setLockEnabled(on: boolean): Promise<boolean>;
  unlock(): Promise<void>;
  /** Locked, and the person only wants to look at cars: the app as a visitor sees it, until they unlock. */
  browseLocked(): void;
  /** Opens a link to the site: a screen when the app has one, else the in-app browser. */
  open(link: string): void;
  portal: Portal;
  /** REQ-1003: the Admin's preview of another portal (read only), or of the app signed out; null when not previewing */
  preview: Preview | null;
  startPreview(key: string): Promise<string | null>;
  endPreview(): Promise<void>;
  /** REQ-1306: customer tablet mode: the app signed out for whoever holds it, until a staff member unlocks the device */
  startKiosk(): Promise<string | null>;
  leaveKiosk(): Promise<void>;
}
export type Preview = { kind: 'public'; label: string; /** looking at cars while the app is locked */ locked?: boolean } | { kind: 'kiosk'; token: string } | { kind: 'as'; label: string; name: string; token: string; home: string };
const Ctx = createContext<Value | null>(null);
const SNAP_CONFIG = 'snap.config.v1';
const SNAP_ME = 'snap.me.v1';
const KIOSK_FLAG = 'kiosk';
/** The app state where a provider exists, else null (the Speak button of a text box works without it). */
export const useAppOrNull = (): Value | null => useContext(Ctx);
export const useApp = (): Value => { const v = useContext(Ctx); if (!v) throw new Error('AppProvider is missing'); return v; };

export function AppProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [session, setSession] = useState<MobileSession | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [connected, setConnected] = useState(true);
  const [reachable, setReachable] = useState(true);
  const [lockAvailable, setLockAvailable] = useState(false);
  const [lock, setLock] = useState<LockState>({ enabled: false, signedIn: false, locked: false, backgroundAt: null });
  const meRef = useRef<Me | null>(null);
  meRef.current = me;
  // REQ-1003: kept in memory only (a restart of the app is back to the Admin's own account); the customer tablet (REQ-1306) is
  // kept on the device, so closing the app never opens the staff member's account
  const [preview, setPreview] = useState<Preview | null>(null);
  const previewRef = useRef<Preview | null>(null);
  previewRef.current = preview;
  const endRef = useRef<() => void>(() => undefined);

  const api = useMemo(() => createClient({ baseUrl: API_URL, fetch: (...a) => fetch(...a), readFile, session: sessionStore, appVersion: APP_VERSION, platform: PLATFORM,
    onReachable: setReachable, onSignedOut: () => { setMe(null); },
    preview: () => { const p = previewRef.current; return !p ? null : p.kind === 'as' ? { as: p.token } : 'public'; },
    onPreviewEnded: () => endRef.current() }), []);

  // REQ-1321: whose reads are kept for no signal, and whose waiting photos are sent; nobody's while an Admin previews
  const keepFor = useCallback((id: string | null) => { saved.as(id); photosAs(api, id); }, [api]);

  const reloadMe = useCallback(async (): Promise<Me | null> => {
    const r = await api.call('me');
    if (r.ok) { setMe(r.data); return r.data; }
    if (r.code === 'auth') setMe(null);
    return meRef.current;
  }, [api]);
  // REQ-1251: a pull reads the account again too, so a screen with nothing of its own to read still refreshes
  useEffect(() => { const f = () => { void reloadMe(); }; mounted.add(f); return () => { mounted.delete(f); }; }, [reloadMe]);

  // start: the session from the keychain, the lock setting, the site's settings for the app, then the account
  useEffect(() => {
    let live = true;
    // another account, or nobody: nothing loaded for the last person stays in memory or on screen
    let who: string | null | undefined;
    const off = sessionStore.subscribe((s) => {
      if (who !== undefined && who !== (s?.user.id ?? null)) { forgetLoaded(); void saved.wipe(); void stopLocation(); }
      who = s?.user.id ?? null;
      keepFor(previewRef.current ? null : who);
      setSession(s); setLock((l) => ({ ...l, signedIn: !!s })); if (!s) setMe(null);
    });
    // r49 (reel 7): the first screen is drawn from the snapshots kept last time (src/logic/snapshot.ts), with no request
    // first; the settings and the account then refresh in the background. Only a signed-in person with no snapshot of
    // their account waits for it (the first screen depends on their portals).
    void (async () => {
      const [s, flag, can, cfgRaw, meRaw, tablet] = await Promise.all([sessionStore.get(), getFlag(LOCK_FLAG), canLock(), getFlag(SNAP_CONFIG), getFlag(SNAP_ME), getFlag(KIOSK_FLAG)]);
      if (!live) return;
      if (tablet) { previewRef.current = { kind: 'kiosk', token: tablet }; setPreview(previewRef.current); setQuiet(true); }
      who = s?.user.id ?? null;
      keepFor(tablet ? null : who); void draftsAs(tablet ? null : who);
      setSession(s); setLockAvailable(can);
      setLock((l) => onForeground({ ...l, enabled: flag === '1' && can, signedIn: !!s }, Date.now(), true));
      const now = Date.now();
      const cfgSnap = readSnapshot<AppConfig>(cfgRaw, now);
      const meSnap = s && !tablet ? readSnapshot<Me>(meRaw, now, s.user.id) : null;
      if (cfgSnap) setConfig(cfgSnap);
      if (meSnap) setMe(meSnap);
      const cfgCall = api.call('config').then((c) => { if (live && c.ok) setConfig(c.data); });
      const account = s && !tablet ? reloadMe() : Promise.resolve(null);
      if (!s || meSnap || tablet) { setReady(true); return; }
      await Promise.all([cfgCall, account]);
      if (live) setReady(true);
    })();
    return () => { live = false; off(); };
  }, [api, reloadMe, keepFor]);

  // the snapshots for the next launch: kept whenever the settings or the account change; the account's is dropped at sign-out
  useEffect(() => { if (config) void setFlag(SNAP_CONFIG, packSnapshot(config, null, Date.now())); }, [config]);
  useEffect(() => {
    if (!ready) return;
    void setFlag(SNAP_ME, me && session && me.user.id === session.user.id ? packSnapshot(me, me.user.id, Date.now()) : null);
  }, [ready, me, session]);

  // the connection, and the lock when the app comes back
  useEffect(() => {
    const net = NetInfo.addEventListener((st) => { const on = st.isConnected !== false; setConnected(on); if (on) setReachable(true); });
    const sub = PhoneState.addEventListener('change', (st) => {
      if (st === 'background' || st === 'inactive') setLock((l) => onBackground(l, Date.now()));
      if (st === 'active') setLock((l) => onForeground(l, Date.now()));
    });
    return () => { net(); sub.remove(); };
  }, []);
  // the settings again until they came: a cold start with no connection, or a first request that failed
  useEffect(() => {
    if (!ready || config || !connected) return;
    let live = true; let timer: ReturnType<typeof setTimeout>;
    const ask = (wait: number) => void api.call('config').then((c) => { if (!live) return; if (c.ok) setConfig(c.data); else timer = setTimeout(() => ask(Math.min(wait * 2, 60000)), wait); });
    ask(3000);
    return () => { live = false; clearTimeout(timer); };
  }, [ready, config, connected, api]);

  // REQ-1321: the connection is back: what could not be read is read again, and the photos that waited are sent
  const online = connected && reachable;
  useEffect(() => { if (!online) return; for (const f of [...unanswered]) f(); sendWaitingPhotos(); }, [online]);

  const portal: Portal = me?.roles.admin ? 'admin' : me?.roles.field ? 'field' : me?.roles.staff ? 'staff' : me?.roles.owner ? 'owner' : 'renter';
  const portalRef = useRef(portal);
  portalRef.current = portal;

  const open = useCallback((link: string) => {
    const t = targetFor(link, SITE_HOSTS);
    // the customer tablet stays on its own screen, whatever is tapped
    if (!t || previewRef.current?.kind === 'kiosk') return;
    if (t.kind === 'screen') router.push(ownMessages(t.href, meRef.current?.roles as never) as never);
    else void openSite(t.path, config?.site_url);
  }, [router, config?.site_url]);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => (session ? watchPush(api, () => portalRef.current, (u) => openRef.current(u)) : undefined), [api, !!session]); // eslint-disable-line react-hooks/exhaustive-deps
  // Location on the live map (src/location): asked again when the account loads, when the app comes back, and every 5 minutes
  const meId = preview ? null : me?.user.id ?? null;
  useEffect(() => { if (meId) void keepPushOn(api, portalRef.current).catch(() => undefined); }, [api, meId]);
  useEffect(() => {
    if (!meId) return;
    setLocationClient(api);
    void syncLocation({ prompt: true });
    const t = setInterval(() => { if (PhoneState.currentState === 'active') void syncLocation(); }, STATE_MS);
    const sub = PhoneState.addEventListener('change', (st) => { if (st === 'active') void syncLocation({ prompt: true }); });
    return () => { clearInterval(t); sub.remove(); };
  }, [api, meId]);

  const goHome = useCallback((m: Me | null) => {
    const tab = homeTab(m?.roles ?? null);
    router.replace((tab === 'home' ? '/' : `/${tab === 'explore' ? 'cars' : tab}`) as never);
  }, [router]);
  const endPreview = useCallback(async () => {
    if (!previewRef.current || previewRef.current.kind === 'kiosk') return;
    previewRef.current = null; setPreview(null);
    forgetLoaded(); setMe(null); keepFor((await sessionStore.get())?.user.id ?? null);
    goHome(await reloadMe());
  }, [reloadMe, goHome, keepFor]);
  endRef.current = () => { void endPreview(); };
  const startKiosk = useCallback(async (): Promise<string | null> => {
    // leaving is the device's own face, finger or passcode, so a device with none cannot be handed over
    if (!(await deviceSecure())) return 'Set a passcode on this device first, then start the customer tablet.';
    const r = await api.call('kiosk.start');
    if (!r.ok) return r.message;
    await setFlag(KIOSK_FLAG, r.data.token);
    // signed out here: nothing of the staff member stays on the device, and no alert of theirs reaches it
    await stopLocation().catch(() => undefined);
    await forgetPushOnSignOut(api).catch(() => undefined);
    await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
    await api.signOut();
    previewRef.current = { kind: 'kiosk', token: r.data.token }; setPreview(previewRef.current); setQuiet(true);
    keepFor(null); wipeDrafts(); forgetLoaded(); setMe(null);
    return null;
  }, [api, keepFor]);
  const startPreview = useCallback(async (key: string): Promise<string | null> => {
    const d = DEMOS.find((x) => x.key === key);
    if (!d) return 'Choose a portal to preview.';
    if (!d.as) {
      previewRef.current = { kind: 'public', label: d.label }; setPreview(previewRef.current); keepFor(null);
      forgetLoaded(); setMe(null);
      goHome(null);
      return null;
    }
    const r = await api.call('admin.preview', { body: { demo: key as never } });
    if (!r.ok) return r.message;
    previewRef.current = { kind: 'as', label: r.data.label, name: r.data.name, token: r.data.token, home: r.data.home }; setPreview(previewRef.current); keepFor(null);
    forgetLoaded(); setMe(null);
    goHome(await reloadMe());
    return null;
  }, [api, reloadMe, goHome, keepFor]);

  const value: Value = {
    preview, startPreview, endPreview, startKiosk,
    async leaveKiosk() {
      if (previewRef.current?.kind !== 'kiosk') return;
      // the device's own face, finger or passcode, always; then staff sign in again
      if (Platform.OS !== 'web' && !(await unlockWithDevice('Leave customer tablet'))) return;
      await setFlag(KIOSK_FLAG, null); setQuiet(false); setLock(onUnlocked);
      previewRef.current = null; setPreview(null); forgetLoaded(); setMe(null);
      router.replace('/sign-in' as never);
    },
    api, ready, config, session: preview && preview.kind !== 'as' ? null : session, me: preview && preview.kind !== 'as' ? null : me, online, locked: lock.locked && preview?.kind !== 'kiosk', lockEnabled: lock.enabled, lockAvailable, portal, open, reloadMe,
    async signedIn(s) { await draftsAs(s.user.id); await api.adopt(s); return reloadMe(); },
    async signOut() { if (previewRef.current?.kind === 'kiosk') return; if (previewRef.current) return endPreview(); await stopLocation().catch(() => undefined); await forgetPushOnSignOut(api).catch(() => undefined); await api.signOut(); setMe(null); forgetLoaded(); wipeDrafts(); if (router.canDismiss()) router.dismissAll(); goHome(null); },
    async setLockEnabled(on) {
      // turning it on or off asks for the face, the finger or the passcode first
      if (!(await unlockWithDevice(on ? 'Turn on app lock' : 'Turn off app lock'))) return false;
      await setFlag(LOCK_FLAG, on ? '1' : null);
      setLock((l) => ({ ...l, enabled: on, locked: false }));
      return true;
    },
    async unlock() {
      if (!(await unlockWithDevice())) return;
      setLock(onUnlocked);
      if (previewRef.current?.kind === 'public' && previewRef.current.locked) await endPreview();
    },
    browseLocked() {
      previewRef.current = { kind: 'public', label: 'Your account is locked', locked: true }; setPreview(previewRef.current); keepFor(null);
      forgetLoaded(); setMe(null); goHome(null);
    }
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// ---------------------------------------------------------------- loading a screen's data
const lastGood = new Map<string, { at: number; data: unknown }>();
const mounted = new Set<() => void>();
/** REQ-1321: the reads on screen the server never answered: read again when the connection is back. */
const unanswered = new Set<() => void>();
/** When each kept copy now on screen was loaded (the offline banner says the oldest). */
const copies = new Map<object, number>();
const copyLs = new Set<() => void>();
export const useCopyAt = (): number | null => useSyncExternalStore((l) => { copyLs.add(l); return () => { copyLs.delete(l); }; }, () => (copies.size ? Math.min(...copies.values()) : null), () => null);
/** A read this phone will need with no signal, loaded and kept before it is asked for (the next trip, the day's jobs). */
export async function keepAhead(key: string, load: () => Promise<{ ok: true; data: unknown } | { ok: false }>): Promise<void> {
  const had = await saved.get(key);
  if (had && Date.now() - had.at < 3 * 3600_000) return;
  const turn = saved.turn();
  const r = await load();
  if (r.ok) await saved.put(key, r.data, turn);
}
/** REQ-1251: reload every read of the screens now mounted (the pull-down of a screen that has no reload of its own). */
export const reloadAllLoaded = () => { for (const f of [...mounted]) f(); };
export interface Loaded<T> { data: T | null; loading: boolean; error: string | null; code: string | null; reload: () => void; refreshing: boolean; /** when what is shown was loaded, if the newest try failed (offline) */ staleAt: number | null }
/** One read of the API for a screen. The last good answer stays on screen when a reload fails (no connection). */
export function useLoad<T>(key: string | null, load: () => Promise<{ ok: true; data: T } | { ok: false; code: string; message: string }>): Loaded<T> {
  type State = { key: string | null; data: T | null; loading: boolean; error: string | null; code: string | null; refreshing: boolean; staleAt: number | null };
  const fresh = (k: string | null): State => {
    const hit = k ? lastGood.get(k) : undefined;
    return { key: k, data: (hit?.data as T | undefined) ?? null, loading: !!k && !hit, error: null, code: null, refreshing: false, staleAt: null };
  };
  const [state, set] = useState<State>(() => fresh(key));
  const fn = useRef(load); fn.current = load;
  const run = useCallback((refreshing: boolean, quiet = false) => {
    if (!key) { set(fresh(null)); return; }
    // another read (other dates, another trip): never the last read's answer under the new question
    if (!quiet) set((s) => (s.key === key ? { ...s, loading: s.data === null, refreshing, error: null } : fresh(key)));
    const turn = saved.turn();
    let answered = false;
    // REQ-1321: no answer: the copy kept on this phone, said to be from then; a poor signal waits 6 seconds, not 20
    const copy = async (r: { code: string; message: string } | null) => {
      const kept = lastGood.has(key) ? null : await saved.get<T>(key);
      if (!kept || (!r && answered)) return false;
      set((s) => (s.key !== key ? s : s.data !== null ? { ...s, loading: false, refreshing: !r, code: r?.code ?? null } : { key, data: kept.data, loading: false, error: null, code: r?.code ?? null, refreshing: !r, staleAt: kept.at }));
      return true;
    };
    const slow = setTimeout(() => { void copy(null); }, 6000);
    void fn.current().then(async (r) => {
      answered = true; clearTimeout(slow);
      if (r.ok) void saved.put(key, r.data, turn);
      else if (unreached(r.code) && await copy(r)) return;
      set((s) => {
        if (s.key !== key) return s;
        if (r.ok) { lastGood.set(key, { at: Date.now(), data: r.data }); return { key, data: r.data, loading: false, error: null, code: null, refreshing: false, staleAt: null }; }
        // the server answered and refused: a copy kept on this phone is not shown any longer
        if (!lastGood.has(key) && !unreached(r.code) && r.code !== 'error' && r.code !== 'cancelled') return { key, data: null, loading: false, error: r.message, code: r.code, refreshing: false, staleAt: null };
        // only a server that does not answer, or breaks, makes what is on screen a copy: one that refuses has answered
        const down = unreached(r.code) || r.code === 'error';
        return { ...s, loading: false, refreshing: false, error: r.message, code: r.code, staleAt: s.data !== null ? (down ? lastGood.get(key)?.at ?? s.staleAt : s.staleAt) : null };
      });
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { run(false); }, [run]);
  // REQ-1251: a pull on a screen with no reload of its own reloads every read on screen (reloadAllLoaded)
  useEffect(() => { const f = () => run(true); mounted.add(f); return () => { mounted.delete(f); }; }, [run]);
  // back in the app after a while: what a public page shows is read again, out of sight (logic/renew.ts)
  useEffect(() => {
    if (!key || !publicRead(key)) return;
    const sub = PhoneState.addEventListener('change', (st) => { if (st === 'active' && tooOld(lastGood.get(key)?.at, Date.now())) run(false, true); });
    return () => sub.remove();
  }, [key, run]);
  const missed = unreached(state.code);
  useEffect(() => { if (!missed) return; const f = () => run(true); unanswered.add(f); return () => { unanswered.delete(f); }; }, [missed, run]);
  // a kept copy on screen: the server is asked again every 20 seconds, out of sight
  const copied = missed && state.staleAt !== null;
  useEffect(() => { if (!copied) return; const t = setInterval(() => { if (PhoneState.currentState === 'active') run(false, true); }, 20_000); return () => clearInterval(t); }, [copied, run]);
  useEffect(() => {
    if (state.staleAt === null) return;
    const me = {}; const say = () => { for (const l of copyLs) l(); };
    copies.set(me, state.staleAt); say();
    return () => { copies.delete(me); say(); };
  }, [state.staleAt]);
  // the first render after the key changed still holds the old state: show nothing of it
  const shown = state.key === key ? state : fresh(key);
  return { data: shown.data, loading: shown.loading, error: shown.error, code: shown.code, refreshing: shown.refreshing, staleAt: shown.staleAt, reload: () => run(true) };
}
export const forgetLoaded = (prefix = '') => { for (const k of [...lastGood.keys()]) if (k.startsWith(prefix)) lastGood.delete(k); };
/** A call from a button: busy while it runs, the server's sentence when it is refused. */
export function useAct() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  async function act<I extends RouteId>(name: string, call: () => Promise<Result<I>>): Promise<Result<I>> {
    setBusy(name); setError(null); setFieldErrors({});
    const r = await call();
    if (name !== 'preview') (wentThrough(r) ? worked : failed)(); // a price or a preview is no "Saved"
    setBusy(null);
    if (!r.ok) { setError(r.message); setFieldErrors(r.fieldErrors ?? {}); }
    return r;
  }
  return { busy, error, fieldErrors, act, setError };
}
