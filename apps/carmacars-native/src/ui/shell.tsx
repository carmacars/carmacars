import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useApp, useCopyAt } from '@/app-state';
import { when } from '@/logic/format';
import { color, font, space, type } from '@/theme';
import { Button, Small } from '@/ui/kit';
import { useRail } from '@/ui/layout';

/** REQ-1003: while an Admin previews another portal (or the app signed out), a bar above the tabs says so and takes
 *  them back in one tap. */
export function PreviewBar() {
  const { preview, endPreview, unlock } = useApp();
  const insets = useSafeAreaInsets();
  const rail = useRail();
  if (!preview || preview.kind === 'kiosk') return null;
  const locked = preview.kind === 'public' && !!preview.locked;
  return (
    <View pointerEvents="box-none" style={[s.pvWrap, { bottom: insets.bottom + (rail ? space.sm : 58) }]}>
      <View style={s.pv} accessibilityRole="alert" testID="preview-bar">
        <View style={s.pvDot} />
        <View style={{ flex: 1 }}>
          <Text style={s.pvT} numberOfLines={1}>{locked ? preview.label : preview.kind === 'public' ? 'Signed out' : preview.label}</Text>
          <Text style={s.pvSub} numberOfLines={1}>{locked ? 'Trips and account show after you unlock' : preview.kind === 'public' ? 'Preview: what a visitor sees' : 'Preview: demo account, read only'}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={locked ? 'Unlock' : 'Back to Admin'} hitSlop={8} onPress={() => void (locked ? unlock() : endPreview())} style={({ pressed }) => [s.pvBtn, pressed && { opacity: 0.8 }]} testID="preview-back">
          <Text style={s.pvBtnT}>{locked ? 'Unlock' : 'Back to Admin'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** A thin black bar under the header while the server cannot be reached; screens keep showing what they last loaded. */
export function OfflineBanner() {
  const { online, ready } = useApp();
  const at = useCopyAt();
  if (!ready || (online && !at)) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.offline} testID="offline-banner">
      <Text style={{ color: color.white, fontFamily: font.semi, fontSize: 13 }}>{online ? 'No answer from the server.' : 'No connection.'} {at ? `You see what was loaded ${when(new Date(at).toISOString())}` : 'You see what was loaded before.'} {online ? '' : ' Changes need a signal.'}</Text>
    </View>
  );
}

/** The app lock, when the person turned it on: nothing of the account shows until Face ID, the fingerprint or the passcode
 *  opens it. The phone asks by itself, and again each time the app comes back; cars can be looked at without it. */
export function LockScreen() {
  const { locked, unlock, signOut, browseLocked, preview } = useApp();
  const shown = locked && !(preview?.kind === 'public' && preview.locked);
  const insets = useSafeAreaInsets();
  const ask = useRef(unlock); ask.current = unlock;
  useEffect(() => {
    if (!shown) return;
    // Face ID can only be asked while the app is in front. Its own sheet makes the app inactive, never background, so
    // coming back from that does not ask twice
    let due = true; let busy = false;
    const go = () => { if (!due || busy || AppState.currentState !== 'active') return; due = false; busy = true; void ask.current().finally(() => { busy = false; }); };
    const t = setTimeout(go, 300);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'background') due = true; if (st === 'active') go(); });
    return () => { clearTimeout(t); sub.remove(); };
  }, [shown]);
  if (!shown) return null;
  return (
    <View style={[StyleSheet.absoluteFill, s.lock, { paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.xl }]} accessibilityViewIsModal testID="lock-screen">
      <Image source={require('../../assets/splash-mark.png')} style={{ width: 160, height: 160 }} resizeMode="contain" accessibilityLabel="CarmaCars" />
      <Text style={[type.h2, { color: color.white, textAlign: 'center' }]}>CarmaCars is locked</Text>
      <View style={{ alignSelf: 'stretch', paddingHorizontal: space.xl }}>
        <Button label="Unlock" onPress={() => void unlock()} testID="unlock" />
        <Button label="Look at cars without unlocking" variant="light" onPress={browseLocked} testID="lock-browse" />
        <Button label="Sign out" variant="ghost" onPress={() => void signOut()} style={{ backgroundColor: 'transparent' }} textStyle={{ color: color.white }} />
        <Small style={{ color: '#BBBBBB', textAlign: 'center' }}>Signing out forgets this phone's session.</Small>
      </View>
    </View>
  );
}

const FAKE_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
/**
 * The site's bot check (Cloudflare Turnstile) for the two things a signed-out phone can send: a sign-in code by text and
 * a request to book. The check itself is the site's own page (/app-check) in a small sheet, usually invisible and done
 * in a second; its token goes with the request and the server verifies it exactly as it does for the website.
 */
export function useBotCheck(): { ask: () => Promise<string | null>; sheet: ReactNode; open: boolean } {
  const { config } = useApp();
  const [open, setOpen] = useState(false);
  const done = useRef<((t: string | null) => void) | null>(null);
  const finish = (t: string | null) => { setOpen(false); done.current?.(t); done.current = null; };
  const ask = async (): Promise<string | null> => {
    if (!config || config.turnstile === 'off') return '';
    if (config.turnstile === 'fake') return FAKE_TOKEN;
    return new Promise((resolve) => { done.current = resolve; setOpen(true); });
  };
  const sheet = (
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => finish(null)}>
      <View style={s.sheetBack}>
        <View style={s.sheet}>
          <Text style={type.h3}>Checking it is you, not a bot</Text>
          <Small style={{ marginBottom: space.sm }}>This takes a moment.</Small>
          {open && config ? (
            <WebView source={{ uri: `${config.site_url}/app-check` }} style={{ height: 120, backgroundColor: 'transparent' }} originWhitelist={['https://*']} incognito
              onMessage={(e) => { try { const m = JSON.parse(e.nativeEvent.data) as { type?: string; token?: string }; if (m.type === 'turnstile' && m.token) finish(m.token); } catch { /* not ours */ } }}
              onError={() => finish(null)} />
          ) : null}
          <Button label="Cancel" variant="ghost" onPress={() => finish(null)} />
        </View>
      </View>
    </Modal>
  );
  return { ask, sheet, open };
}
export const BOT_CHECK_FAILED = 'The security check did not finish. Check your connection and try again.';

const s = StyleSheet.create({
  pvWrap: { position: 'absolute', left: space.md, right: space.md, alignItems: 'center', zIndex: 90 },
  pv: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: 520, alignSelf: 'stretch', backgroundColor: color.black, borderRadius: 14,
    paddingVertical: 8, paddingLeft: space.md, paddingRight: 6, shadowColor: color.black, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
  pvDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.red },
  pvT: { color: color.white, fontFamily: font.semi, fontSize: 14 },
  pvSub: { color: '#A1A1A6', fontFamily: font.text, fontSize: 12 },
  pvBtn: { backgroundColor: color.red, borderRadius: 10, paddingHorizontal: 12, minHeight: 34, justifyContent: 'center' },
  pvBtnT: { color: color.white, fontFamily: font.semi, fontSize: 14 },
  offline: { backgroundColor: color.black, paddingVertical: 8, paddingHorizontal: space.lg },
  lock: { backgroundColor: color.black, alignItems: 'center', justifyContent: 'space-between', zIndex: 100 },
  sheetBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: color.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: space.lg, paddingBottom: space.xxl }
});
