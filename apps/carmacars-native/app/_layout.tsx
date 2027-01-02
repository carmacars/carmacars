import { useEffect, useRef } from 'react';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as Linking from 'expo-linking';
import { Platform, Settings } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from '@/app-state';
import { homeTab, mustChoosePortal } from '@/logic/roles';
import { portalsFor } from '@/logic/auth/shared-auth';
import { usePortalChoice } from '@/ui/auth/portal-choice';
import { color } from '@/theme';
import { useFonts } from 'expo-font';
import { LockScreen, OfflineBanner, PreviewBar } from '@/ui/shell';
import { SendingTray } from '@/ui/sending';
import { LaunchScreen } from '@/ui/loader';
import { AppBar } from '@/ui/bar';
import { BarDefaults } from '@/ui/bar-items';
import { PushedFrame, SYSTEM_BAR, SYSTEM_HEADER } from '@/ui/system-bar';
import { useTone } from '@/ui/head';
import { RailFrame, useStrip } from '@/ui/rail';
import { useWidgetSync } from '@/widgets/sync';
import { useShortcuts } from '@/ui/shortcuts';
import { alertsMayOpen } from '@/push';
// defines the live map's background location task before anything else runs (expo-task-manager needs it at the start)
import '@/location';
import { routeTitle } from '@/logic/route-title';
import { redirectSystemPath } from './+native-intent';
import { runTour, tourAt } from '@/ui/tour';
import { catchAll, PageProblem, setHere } from '@/ui/problem';

// The root of the app: the shared state, the black header of every screen, the offline bar and the app lock. Links from
// outside (universal links and app links to carmacars.ca, carmacars://) are turned into screens by app/+native-intent.tsx;
// a tapped alert is opened by the push listener (src/push).
// REQ-1281: an error never closes the app: every screen, and the frame around them, has a Try again page
catchAll();
export { PageProblem as ErrorBoundary };
export const unstable_settings = { screenErrorBoundary: PageProblem };
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
const hideSplash = () => { void SplashScreen.hideAsync().catch(() => undefined); };

// the website's faces (web/src/fonts, as TrueType for the phone)
const FONT_FILES = {
  'inter-400': require('../assets/fonts/inter-400.ttf'), 'inter-500': require('../assets/fonts/inter-500.ttf'), 'inter-600': require('../assets/fonts/inter-600.ttf'),
  'inter-display-600': require('../assets/fonts/inter-display-600.ttf'), 'inter-display-700': require('../assets/fonts/inter-display-700.ttf'), 'inter-display-800': require('../assets/fonts/inter-display-800.ttf')
};

function Shell() {
  const [fontsReady] = useFonts(FONT_FILES);
  const { ready: appReady, me, preview, api, signedIn, locked } = useApp();
  const ready = appReady && fontsReady;
  const router = useRouter();
  const started = useRef(false);
  useWidgetSync();
  useShortcuts();
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    // REQ-777: the store pictures (scripts/sim-shots.sh) start the app with `-shotPath /cars`: a launch argument, so no
    // "Open in CarmaCars?" prompt covers the screen as a carmacars:// link does in the simulator
    const shot = Platform.OS === 'ios' ? Settings.get('shotPath') : undefined;
    if (typeof shot === 'string' && shot.startsWith('/')) {
      if (shot !== '/') router.replace(redirectSystemPath({ path: shot, initial: true }) as never);
      return;
    }
    const tour = tourAt();
    if (tour) { void runTour(tour, api, signedIn); alertsMayOpen(); return; }
    // staff open on their work, owners on their cars; a link that opened the app wins (app/+native-intent.tsx took it there)
    void Linking.getInitialURL().then((url) => {
      if (url && !/^carmacars:\/\/\/?$/.test(url) && !url.startsWith('exp')) return;
      const tab = homeTab(me?.roles ?? null);
      if (tab !== 'home') router.replace(`/${tab === 'explore' ? 'cars' : tab}` as never);
    }).finally(alertsMayOpen);
  }, [ready, me, router]); // eslint-disable-line react-hooks/exhaustive-deps
  // REQ-1253 (the owner, Dec 16: "it seems to always be logged into admin"): an account with several portals opens in the one it
  // picked, never in Admin by default; with none picked on this phone the app asks, as the website's Choose a portal does
  // REQ-1306: customer tablet mode shows its own screen alone: a link, a shortcut or a restart lands there again
  const tablet = preview?.kind === 'kiosk';
  const pathname = usePathname();
  useEffect(() => { if (ready && tablet && pathname !== '/kiosk') router.replace('/kiosk' as never); }, [ready, tablet, pathname, router]);
  const chosen = usePortalChoice(me?.user.id);
  useEffect(() => { setHere(pathname); }, [pathname]);
  useEffect(() => {
    if (!ready || !me || preview || tourAt() || !chosen.loaded || pathname.startsWith('/auth/') || pathname === '/two-step' || pathname === '/sign-in') return;
    if (mustChoosePortal(portalsFor(me.roles).map((p) => p.key), chosen.portal)) router.replace('/auth/choose-portal' as never);
  }, [ready, me, preview, chosen.loaded, chosen.portal, pathname, router]);
  const tone = useTone();
  const shut = !ready || (locked && !(preview?.kind === 'public' && preview.locked));
  // the clock stands on the black of the start screen, the lock and the iPhone Duo's strip; else on the page
  const strip = useStrip();
  const bar = shut || strip ? 'light' : tone;
  return (
    <>
      <StatusBar style={bar} />
      {/* the words are measured in the site's faces: a page drawn before these were loaded kept the widths of the phone's own
          face, and its longest buttons were cut (Home's "Show cars", Dec 25) */}
      {fontsReady ? <RailFrame tabs={ready && !shut && !tablet}>
      {/* every screen's bar: the system's own on an iPhone and an iPad (ui/system-bar.ios.tsx), ui/bar.tsx on Android */}
      <Stack screenOptions={({ route }) => ({ title: routeTitle(route.name), ...(SYSTEM_BAR ? SYSTEM_HEADER : { header: (p) => <AppBar {...p} /> }), contentStyle: { backgroundColor: color.white }, animation: 'default', statusBarStyle: bar })}
        screenLayout={({ children, route }) => <PushedFrame>{children}{route.name === '(tabs)' || route.name === 'kiosk' ? null : <BarDefaults name={route.name} />}</PushedFrame>}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ title: 'Sign in', presentation: 'modal' }} />
        <Stack.Screen name="two-step" options={{ title: 'Two-step sign-in', presentation: 'modal' }} />
        <Stack.Screen name="info/[page]" options={{ title: '' }} />
        <Stack.Screen name="deal/[slug]" options={{ title: 'Deal' }} />
        <Stack.Screen name="car/[slug]" options={{ title: '', headerTransparent: true, ...(SYSTEM_BAR ? {} : { header: (p) => <AppBar {...p} over /> }) }} />
        <Stack.Screen name="kiosk" options={{ headerShown: false, gestureEnabled: false, animation: 'none' }} />
        <Stack.Screen name="chat" options={{ title: 'Chat' }} />
      </Stack>
      <SendingTray />
      <OfflineBanner />
      <PreviewBar />
      <LockScreen />
      </RailFrame> : null}
      {/* one loader from the phone's splash to the first screen's content; the splash goes once this is painted */}
      <LaunchScreen ready={ready} onShown={hideSplash} />
    </>
  );
}

/** REQ-1116: the title bar before a screen names itself: never the route's file path ("owner/partner/index" showed). */
export default function Root() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <Shell />
      </AppProvider>
    </SafeAreaProvider>
  );
}
