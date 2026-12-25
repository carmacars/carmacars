import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as PhoneState, BackHandler, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { forgetLoaded, useApp, useLoad } from '@/app-state';
import { KIOSK as K, kioskQuiet, type KioskScreenName } from '@/logic/book/web';
import { color, radius, space, type } from '@/theme';
import { Busy, Button, Failed, Notice } from '@/ui/kit';
import { PageScreen } from '@/ui/page';
import { RequestWizard, type WizardParams } from '@/ui/book/Wizard';
import { useCarList } from '@/ui/book/lists';
import Cars from '../../../app/(tabs)/cars';
import { KioskCtx, type KioskValue } from './context';
import { mid as s0, Over } from './Over';

// Customer tablet mode in the app (REQ-1306; the website's /kiosk): the app's own Cars list and request form, one customer at a
// time, with no tabs, no menu and nothing of the staff member. Started by staff (StartPanel); left with the device's own
// face, finger or passcode (app-state.tsx leaveKiosk). Nothing a customer typed is kept on the device.
export function KioskScreen() {
  const { preview, me } = useApp();
  if (preview?.kind === 'kiosk') return <Tablet token={preview.token} />;
  return <StartPanel staff={!!(me?.roles.admin || me?.roles.va)} />;
}

function StartPanel({ staff }: { staff: boolean }) {
  const { startKiosk } = useApp();
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const start = async () => { setBusy(true); setError(''); const e = await startKiosk(); setBusy(false); if (e) setError(e); };
  return (
    <View style={[s.mid, { paddingTop: inset.top + space.xl }]} testID="kiosk-panel">
      <Text accessibilityRole="header" style={[type.d1, s.c]}>{K.modeTitle}</Text>
      <Text style={[type.lead, s.c, s.w]}>{staff ? K.modeBodyApp : K.staffOnly}</Text>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <View style={s.btns}>
        {staff ? <Button size="lg" label={busy ? K.modeStarting : K.modeStart} busy={busy} onPress={() => void start()} testID="kiosk-begin" /> : null}
        <Button size="lg" variant="ghost" label={K.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/' as never))} />
      </View>
    </View>
  );
}

function Tablet({ token }: { token: string }) {
  useKeepAwake();
  const { leaveKiosk } = useApp();
  const inset = useSafeAreaInsets();
  const saved = useCarList('saved'), compare = useCarList('compare'), recent = useCarList('recent');
  const [screen, setScreen] = useState<KioskScreenName>('welcome');
  const [who, setWho] = useState(0);
  const [params, setParams] = useState<WizardParams>({});
  const [sent, setSent] = useState<{ number: string; first: string } | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const touched = useRef(Date.now());
  const held = useRef(false);
  const answers: KioskValue['answers'] = useRef(null);
  const clearLists = useRef(() => undefined as void);
  clearLists.current = () => { for (const l of [saved, compare, recent]) void l.clear(); };

  const clear = useCallback(() => { answers.current = null; held.current = false; forgetLoaded('book.quote'); forgetLoaded('book.cardCheck'); clearLists.current(); }, []);
  const next = useCallback(() => {
    clear();
    setSent(null); setLeft(null); setAsking(false); setReading(null); setParams({});
    touched.current = Date.now(); setWho((n) => n + 1); setScreen('welcome');
  }, [clear]);
  const go = (to: KioskScreenName) => { touched.current = Date.now(); setScreen(to); };

  // the quiet time, by the clock (a sleeping tablet stops timers): asked, then cleared
  useEffect(() => {
    if (screen === 'welcome') return;
    const tick = () => {
      if (held.current) { touched.current = Date.now(); setLeft(null); return; }
      const q = kioskQuiet(screen, Date.now() - touched.current);
      if (q === 0) next(); else setLeft(q);
    };
    const t = setInterval(tick, 1000);
    const sub = PhoneState.addEventListener('change', (st) => { if (st === 'active') tick(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [screen, next]);
  useEffect(() => { const b = BackHandler.addEventListener('hardwareBackPress', () => true); return () => b.remove(); }, []);

  const value = useMemo<KioskValue>(() => ({
    token, answers,
    pick: (slug, dates) => { setParams({ slug, ...dates }); go('form'); },
    read: setReading, hold: (on) => { held.current = on; }, touch: () => { touched.current = Date.now(); },
    sent: (r) => { clear(); setSent(r); go('sent'); },
    again: next
  }), [token, clear, next]);
  const touch = () => { touched.current = Date.now(); if (left !== null) setLeft(null); return false; };

  return (
    <KioskCtx.Provider value={value}>
      <View style={{ flex: 1, backgroundColor: screen === 'welcome' ? color.black : color.white }} onStartShouldSetResponderCapture={touch} testID={`kiosk-${screen}`}>
        {screen === 'welcome' ? (<>
          <Pressable accessibilityRole="button" accessibilityLabel={K.start} onPress={() => go('cars')} style={s.mid} testID="kiosk-start">
            <Image source={require('../../../assets/icon.png')} style={{ width: 96, height: 96, borderRadius: radius.lg }} resizeMode="contain" />
            <Text accessibilityRole="header" style={[type.d1, s.c, { color: color.white }]}>{K.hello}</Text>
            <Text style={[type.lead, s.c, s.w, { color: color.quiet }]}>{K.line}</Text>
            <View style={s.btns}><Button size="lg" label={K.start} onPress={() => go('cars')} /></View>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void leaveKiosk()} style={[s.staff, { paddingBottom: inset.bottom + space.lg }]} testID="kiosk-staff"><Text style={[type.small, { color: color.quiet }]}>{K.staff}</Text></Pressable>
        </>) : null}
        {screen === 'cars' || screen === 'form' ? (<>
          <View style={[s.bar, { paddingTop: inset.top + space.sm }]}>
            <Image source={require('../../../assets/icon.png')} style={{ width: 36, height: 36, borderRadius: radius.md }} resizeMode="contain" />
            <View style={{ flex: 1 }} />
            {screen === 'form' ? <Bar label={K.cars} onPress={() => go('cars')} testID="kiosk-cars-again" /> : null}
            <Bar label={K.again} onPress={() => (screen === 'form' ? setAsking(true) : next())} testID="kiosk-again" />
          </View>
          <View style={{ flex: 1 }} key={who}>{screen === 'cars' ? <Cars /> : <RequestWizard key={params.slug} params={params} />}</View>
        </>) : null}
        {screen === 'sent' && sent ? (
          <View style={s.mid}>
            <Text accessibilityRole="header" style={[type.d1, s.c]}>{K.sentTitle(sent.first)}</Text>
            <Text style={[type.h2, s.c]}>{K.number} {sent.number}</Text>
            <Text style={[type.lead, s.c, s.w]}>{K.sentBody}</Text>
            <View style={s.btns}><Button size="lg" label={K.done} onPress={next} testID="kiosk-done" /></View>
          </View>) : null}
      </View>
      <Over open={left !== null} title={K.thereTitle} body={K.thereBody(left ?? 0)} onTouch={touch}><Button size="lg" label={K.thereYes} onPress={touch} testID="kiosk-there" /></Over>
      <Over open={asking && left === null} title={K.againTitle} body={K.againBody} onTouch={touch}>
        <Button size="lg" label={K.againYes} onPress={next} testID="kiosk-again-yes" /><Button size="lg" variant="ghost" label={K.againNo} onPress={() => setAsking(false)} /></Over>
      <Modal visible={!!reading} animationType="none" onRequestClose={() => setReading(null)}>
        <View style={{ flex: 1, backgroundColor: color.white, paddingTop: inset.top }} onStartShouldSetResponderCapture={touch}>
          <View style={{ padding: space.md, alignItems: 'flex-end' }}><Button label={K.close} onPress={() => setReading(null)} testID="kiosk-read-close" /></View>
          {reading ? <Policy path={reading} /> : null}
        </View>
      </Modal>
    </KioskCtx.Provider>
  );
}

const Bar = ({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={s.barBtn} testID={testID}><Text style={[type.label, { color: color.white }]}>{label}</Text></Pressable>
);

function Policy({ path }: { path: string }) {
  const { api } = useApp();
  const doc = useLoad(`page:${path}`, () => api.call('content.path', { query: { path } }));
  if (doc.loading) return <Busy label="Loading" />;
  return doc.data ? <PageScreen doc={doc.data} testID="kiosk-policy" /> : <Failed message={K.readFail} onRetry={doc.reload} />;
}

const s = StyleSheet.create({
  ...s0,
  staff: { position: 'absolute', right: 0, bottom: 0, padding: space.lg, minWidth: 64, minHeight: 64, alignItems: 'flex-end', justifyContent: 'flex-end' },
  bar: { backgroundColor: color.black, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  barBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: 24, borderWidth: 1.5, borderColor: color.white }
});
