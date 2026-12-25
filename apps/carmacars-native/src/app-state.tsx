import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Notifications from 'expo-notifications';
import { AppState as PhoneState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useRouter } from 'expo-router';
import { createClient, type Client, type Result } from '@/api/client';
import { DEMOS, STATE_MS, type AppConfig, type Me, type MobileSession, type Portal, type RouteId } from '@/shared';
import { API_URL, APP_VERSION, canLock, deviceSecure, getFlag, openSite, PLATFORM, sessionStore, setFlag, SITE_HOSTS, unlockWithDevice } from '@/native';
import { onBackground, onForeground, onUnlocked, type LockState } from '@/logic/lock';
import { targetFor } from '@/logic/links';
import { homeTab } from '@/logic/roles';
import { packSnapshot, readSnapshot } from '@/logic/snapshot';
import { forgetPushOnSignOut, watchPush } from '@/push';
import { setQuiet } from '@/push/quiet';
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
export type Preview = { kind: 'public'; label: string } | { kind: 'kiosk'; token: string } | { kind: 'as'; label: string; name: string; token: string; home: string };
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

  const api = useMemo(() => createClient({ baseUrl: API_URL, fetch: (...a) => fetch(...a), session: sessionStore, appVersion: APP_VERSION, platform: PLATFORM,
    onReachable: setReachable, onSignedOut: () => { setMe(null); },
    preview: () => { const p = previewRef.current; return !p ? null : p.kind === 'as' ? { as: p.token } : 'public'; },
    onPreviewEnded: () => endRef.current() }), []);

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
      if (who !== undefined && who !== (s?.user.id ?? null)) { forgetLoaded(); void stopLocation(); }
      who = s?.user.id ?? null;
      setSession(s); setLock((l) => ({ ...l, signedIn: !!s })); if (!s) setMe(null);
    });
    // r49 (reel 7): the first screen is drawn from the snapshots kept last time (src/logic/snapshot.ts), with no request
    // first; the settings and the account then refresh in the background. Only a signed-in person with no snapshot of
    // their account waits for it (the first screen depends on their portals).
    void (async () => {
      const [s, flag, can, cfgRaw, meRaw, tablet] = await Promise.all([sessionStore.get(), getFlag('lock'), canLock(), getFlag(SNAP_CONFIG), getFlag(SNAP_ME), getFlag(KIOSK_FLAG)]);
      if (!live) return;
      if (tablet) { previewRef.current = { kind: 'kiosk', token: tablet }; setPreview(previewRef.current); setQuiet(true); }
      who = s?.user.id ?? null;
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
  }, [api, reloadMe]);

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
  // the settings again once the server is reachable (a cold start with no connection)
  useEffect(() => {
    if (ready && !config && connected) void api.call('config').then((c) => { if (c.ok) setConfig(c.data); });
  }, [ready, config, connected, api]);

  const portal: Portal = me?.roles.admin ? 'admin' : me?.roles.field ? 'field' : me?.roles.staff ? 'staff' : me?.roles.owner ? 'owner' : 'renter';
  const portalRef = useRef(portal);
  portalRef.current = portal;

  const open = useCallback((link: string) => {
    const t = targetFor(link, SITE_HOSTS);
    // the customer tablet stays on its own screen, whatever is tapped
    if (!t || previewRef.current?.kind === 'kiosk') return;
    if (t.kind === 'screen') router.push(t.href as never);
    else void openSite(t.path, config?.site_url);
  }, [router, config?.site_url]);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => (session ? watchPush(api, () => portalRef.current, (u) => openRef.current(u)) : undefined), [api, !!session]); // eslint-disable-line react-hooks/exhaustive-deps
  // Location on the live map (src/location): asked again when the account loads, when the app comes back, and every 5 minutes
  const meId = preview ? null : me?.user.id ?? null;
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
    if (!previewRef.current) return;
    previewRef.current = null; setPreview(null);
    forgetLoaded(); setMe(null);
    goHome(await reloadMe());
  }, [reloadMe, goHome]);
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
    forgetLoaded(); setMe(null);
    return null;
  }, [api]);
  const startPreview = useCallback(async (key: string): Promise<string | null> => {
    const d = DEMOS.find((x) => x.key === key);
    if (!d) return 'Choose a portal to preview.';
    if (!d.as) {
      previewRef.current = { kind: 'public', label: d.label }; setPreview(previewRef.current);
      forgetLoaded(); setMe(null);
      goHome(null);
      return null;
    }
    const r = await api.call('admin.preview', { body: { demo: key as never } });
    if (!r.ok) return r.message;
    previewRef.current = { kind: 'as', label: r.data.label, name: r.data.name, token: r.data.token, home: r.data.home }; setPreview(previewRef.current);
    forgetLoaded(); setMe(null);
    goHome(await reloadMe());
    return null;
  }, [api, reloadMe, goHome]);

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
    api, ready, config, session: preview && preview.kind !== 'as' ? null : session, me: preview && preview.kind !== 'as' ? null : me, online: connected && reachable, locked: lock.locked && preview?.kind !== 'kiosk', lockEnabled: lock.enabled, lockAvailable, portal, open, reloadMe,
    async signedIn(s) { await api.adopt(s); return reloadMe(); },
    async signOut() { if (previewRef.current?.kind === 'kiosk') return; if (previewRef.current) return endPreview(); await stopLocation().catch(() => undefined); await forgetPushOnSignOut(api).catch(() => undefined); await api.signOut(); setMe(null); },
    async setLockEnabled(on) {
      // turning it on or off asks for the face, the finger or the passcode first
      if (!(await unlockWithDevice(on ? 'Turn on app lock' : 'Turn off app lock'))) return false;
      await setFlag('lock', on ? '1' : null);
      setLock((l) => ({ ...l, enabled: on, locked: false }));
      return true;
    },
    async unlock() { if (await unlockWithDevice()) setLock(onUnlocked); }
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// ---------------------------------------------------------------- loading a screen's data
const lastGood = new Map<string, { at: number; data: unknown }>();
const mounted = new Set<() => void>();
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
  const run = useCallback((refreshing: boolean) => {
    if (!key) { set(fresh(null)); return; }
    // another read (other dates, another trip): never the last read's answer under the new question
    set((s) => (s.key === key ? { ...s, loading: s.data === null, refreshing, error: null } : fresh(key)));
    void fn.current().then((r) => {
      set((s) => {
        if (s.key !== key) return s;
        if (r.ok) { lastGood.set(key, { at: Date.now(), data: r.data }); return { key, data: r.data, loading: false, error: null, code: null, refreshing: false, staleAt: null }; }
        return { ...s, loading: false, refreshing: false, error: r.message, code: r.code, staleAt: s.data !== null ? lastGood.get(key)?.at ?? null : null };
      });
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { run(false); }, [run]);
  // REQ-1251: a pull on a screen with no reload of its own reloads every read on screen (reloadAllLoaded)
  useEffect(() => { const f = () => run(true); mounted.add(f); return () => { mounted.delete(f); }; }, [run]);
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
    setBusy(null);
    if (!r.ok) { setError(r.message); setFieldErrors(r.fieldErrors ?? {}); }
    return r;
  }
  return { busy, error, fieldErrors, act, setError };
}
