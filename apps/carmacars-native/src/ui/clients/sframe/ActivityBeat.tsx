import { useEffect, useRef, useState } from 'react';
import { AppState, DeviceEventEmitter, Keyboard, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, radius, shadow, space, type } from '@/theme';
import { Button } from '@/ui/kit';
import { activity } from '@/ui/screen/activity';
import { floating } from '@/ui/screen/overlay';
import type { ClientComp } from '../types';
import { TRACKING_EVENT } from '../sfield/ActivityBeat';
import { useFn } from './parts';
import { beatDue, nudgeDue } from './web';

// web/src/features/staff-clock/ActivityBeat.tsx (1800): the inactivity tracker of the office staff, on every staff page.
// A real interaction (a touch, the keyboard) sends one beat a minute at most (the fact only, never what was touched).
// Nothing is sent while the app is in the background. While counted (clocked in, not on a break) "Still there?" shows
// after the nudge minutes without interaction; any interaction hides it. The clock card tells it at once (TrackingSignal).
type Signal = { tracking: boolean; nudgeMinutes: number };

const Beat: ClientComp<Record<string, never>> = () => {
  const fn = useFn();
  const insets = useSafeAreaInsets();
  const st = useRef({ tracking: true, nudge: 8, lastSent: 0, lastActive: Date.now(), sending: false });
  const [nudge, setNudge] = useState(false);
  useEffect(() => {
    const s = st.current;
    const send = () => {
      if (s.sending || AppState.currentState !== 'active') return;
      s.sending = true; s.lastSent = Date.now();
      fn<{ tracking?: boolean; nudge_minutes?: number }>('activityBeat').then((r) => {
        const v = r.ok ? r.data : null;
        if (v && typeof v.tracking === 'boolean') s.tracking = v.tracking;
        if (v && typeof v.nudge_minutes === 'number') s.nudge = v.nudge_minutes;
      }).catch(() => undefined).finally(() => { s.sending = false; });
    };
    const act = () => {
      s.lastActive = Date.now();
      setNudge(false);
      if (beatDue(s.lastSent, s.lastActive, s.tracking)) send();
    };
    const offTouch = activity.on(act);
    const kb = Keyboard.addListener('keyboardDidShow', act);
    const app = AppState.addEventListener('change', (a) => { if (a === 'active') act(); });
    const sig = DeviceEventEmitter.addListener(TRACKING_EVENT, (d: Signal) => {
      const was = s.tracking;
      s.tracking = d.tracking; s.nudge = d.nudgeMinutes;
      if (d.tracking && !was) { s.lastActive = Date.now(); s.lastSent = 0; }
      if (!d.tracking) setNudge(false);
    });
    act();
    const tick = setInterval(() => setNudge(nudgeDue(s.lastActive, Date.now(), s.nudge, s.tracking, AppState.currentState === 'active')), 15_000);
    return () => { offTouch(); kb.remove(); app.remove(); sig.remove(); clearInterval(tick); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!nudge) return null;
  return (
    <View style={[s.card, { bottom: insets.bottom + space.md }]} accessibilityRole="alert" testID="va-still-there">
      <Text style={s.text}>Still there? </Text>
      <Button label="I'm here" onPress={() => { st.current.lastActive = Date.now(); setNudge(false); }} />
    </View>
  );
};
export const ActivityBeat = floating(Beat);

const s = StyleSheet.create({
  card: { position: 'absolute', left: space.md, right: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, padding: space.md,
    backgroundColor: color.white, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, ...shadow },
  text: { ...type.small, color: color.ink, flexShrink: 1 }
});
