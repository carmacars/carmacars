import { useEffect, useRef, useState } from 'react';
import { useHoldsScreen } from '@/push/busy';
import { Image, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { holdPage, OWN_DRAG } from '@/ui/hold-page';
import { Modal } from '@/ui/modal';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import Svg, { Path } from 'react-native-svg';
import ViewShot from 'react-native-view-shot';
import * as Haptics from 'expo-haptics';
import { TOUCH, color, radius, space, textSize, type } from '@/theme';
import { Button, FIELD_BOX, Small } from '@/ui/kit';

// The phone's own date and time pickers, a slider (the site's range input) and a signature box drawn with a finger.

const pad = (n: number) => String(n).padStart(2, '0');
const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromDay = (day: string, time = '12:00') => { const [y, m, d] = day.split('-').map(Number); const [hh, mm] = time.split(':').map(Number); return new Date(y!, m! - 1, d!, hh, mm); };

/** The day in words: the year is said whenever it is not this one, and a birthday has no weekday. */
const dayShown = (day: string, birth: boolean) => {
  const d = fromDay(day);
  return d.toLocaleDateString('en-CA', { ...(birth ? {} : { weekday: 'short' }), month: 'short', day: 'numeric', ...(birth || d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};

/** A date ("2026-11-20") or a time ("10:00"), chosen with the system picker. The values are wall-clock: the server reads them as Toronto time. */
export function WhenField({ label, mode, value, onChange, min, error, testID, hideLabel, onClear }: { label: string; /** a small cross inside the box that empties it */ onClear?: () => void; /** the page has its own words over the field: the label is for a screen reader only */ hideLabel?: boolean; mode: 'date' | 'time'; value: string; onChange: (v: string) => void; min?: string; error?: string | null; testID?: string }) {
  const [open, setOpen] = useState(false);
  // a birthday is decades back: it opens in 1995 on the year wheels, never on today's month or the earliest day allowed
  const birth = mode === 'date' && /birth/i.test(label);
  const current = mode === 'date' ? (value ? fromDay(value) : birth ? fromDay('1995-01-01') : min ? fromDay(min) : new Date()) : fromDay('2026-01-01', value || '10:00');
  const shown = !value ? 'Choose' : mode === 'date' ? dayShown(value, birth) : fromDay('2026-01-01', value).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
  const pick = (d?: Date) => { if (d) onChange(mode === 'date' ? toDay(d) : `${pad(d.getHours())}:${pad(d.getMinutes() - (d.getMinutes() % 15))}`); };
  const press = () => {
    if (Platform.OS === 'android') DateTimePickerAndroid.open({ value: current, mode, is24Hour: false, minimumDate: mode === 'date' && min ? fromDay(min) : undefined, maximumDate: birth ? new Date() : undefined, display: birth ? 'spinner' : 'default', minuteInterval: 15, onChange: (e, d) => { if (e.type === 'set') pick(d); } });
    else setOpen(true);
  };
  // under the page's own label it stands in a column: there flex: 1 made the field as tall as the whole filter form and
  // pushed the form's Show button under the card below (Money, Kickbacks and repairs)
  return (
    <View style={{ flex: hideLabel ? undefined : 1, marginBottom: space.md }}>
      {hideLabel ? null : <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>}
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} onPress={press} style={[s.when, !!error && { borderColor: color.red }]}>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[type.body, { color: value ? color.ink : color.muted }, onClear && { paddingRight: 28 }]}>{shown}</Text>
        {onClear ? <Pressable accessibilityRole="button" accessibilityLabel={`Clear ${label}`} onPress={onClear} hitSlop={6} testID={testID ? `${testID}-clear` : undefined} style={s.clear}><Text style={{ fontSize: textSize.title, lineHeight: 24, color: color.muted }}>×</Text></Pressable> : null}
      </Pressable>
      {error ? <Small style={{ color: color.red, marginTop: space.xs }}>{error}</Small> : null}
      {Platform.OS === 'ios' ? (
        <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <Pressable style={s.back} onPress={() => setOpen(false)} accessibilityLabel="Close" />
          <View style={s.sheet}>
            <DateTimePicker value={current} mode={mode} display={mode === 'date' && !birth ? 'inline' : 'spinner'} minuteInterval={15} minimumDate={mode === 'date' && min ? fromDay(min) : undefined} maximumDate={birth ? new Date() : undefined} accentColor={color.red} themeVariant="light" onChange={(_, d) => pick(d)} />
            {/* Done takes what the wheel or the calendar shows, also when nothing was turned; a birthday is never filled in for them */}
            <Button label="Done" onPress={() => { if (!value && !birth) pick(current); setOpen(false); }} />
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

type Point = [number, number];
const pathOf = (pts: Point[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
/** Sign with a finger. `onSigned` gets the signature as a PNG data URL (what the site's signing stores), or null when cleared. */
export function SignaturePad({ label, hint = 'Sign here', onSigned, height = 170, as = 'data-url' }: { label: string; hint?: string; onSigned: (png: string | null) => void; height?: number;
  /** data-url: "data:image/png;base64,..." (the signing session's own format). file: the address of a PNG file on the phone, to upload. */ as?: 'data-url' | 'file' }) {
  useHoldsScreen();
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const live = useRef<Point[]>([]);
  const [, tick] = useState(0);
  const shot = useRef<{ capture?: () => Promise<string> } | null>(null);
  const capture = () => { setTimeout(() => { void shot.current?.capture?.().then((out: string) => onSigned(as === 'file' ? out : `data:image/png;base64,${out}`)).catch(() => onSigned(null)); }, 60); };
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const letGo = useRef<() => void>(() => undefined);
  useEffect(() => () => letGo.current(), []);
  // a stroke is kept however it ends: the phone can take a touch back (a call, a second finger)
  const end = () => { letGo.current(); const done = live.current; live.current = []; if (done.length > 1) { setStrokes((p) => [...p, done]); capture(); } else tick((n) => n + 1); };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (e) => { letGo.current = holdPage(box.current); live.current = [[e.nativeEvent.locationX, e.nativeEvent.locationY]]; tick((n) => n + 1); },
    onPanResponderMove: (e) => { live.current.push([e.nativeEvent.locationX, e.nativeEvent.locationY]); tick((n) => n + 1); },
    onPanResponderRelease: end, onPanResponderTerminate: end
  })).current;
  const empty = strokes.length === 0 && live.current.length === 0;
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <ViewShot ref={shot as never} options={{ format: 'png', result: as === 'file' ? 'tmpfile' : 'base64', quality: 1 }} style={{ backgroundColor: color.white }}>
        <View ref={box} accessible accessibilityLabel={`${label}. Draw with a finger.`} style={[s.pad, { height, backgroundColor: color.white }]} nativeID={OWN_DRAG} {...pan.panHandlers}>
          {/* the touch is measured from the pad itself, never from a line already drawn */}
          <Svg width="100%" height="100%" pointerEvents="none">
            {[...strokes, live.current].filter((p) => p.length > 1).map((p, i) => <Path key={i} d={pathOf(p)} stroke={color.black} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
          </Svg>
          {empty ? <Text pointerEvents="none" style={s.hint}>{hint}</Text> : null}
        </View>
      </ViewShot>
      {!empty ? <Button label="Clear" variant="ghost" onPress={() => { setStrokes([]); onSigned(null); }} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  reuse: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.ink, borderRadius: radius.sm, padding: space.sm, alignItems: 'center', marginBottom: space.xs },
  clear: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 40, alignItems: 'center', justifyContent: 'center' },
  when: { ...FIELD_BOX, justifyContent: 'center' },
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { backgroundColor: color.white, padding: space.lg, paddingBottom: space.xxl, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  pad: { borderWidth: 1.5, borderColor: color.ink, borderRadius: radius.md, borderStyle: 'dashed', overflow: 'hidden' },
  hint: { position: 'absolute', alignSelf: 'center', top: '42%', color: color.muted, fontSize: 16 }
});

/** A slider (the site's <input type="range">): drag or tap the track; a screen reader moves it a step at a time. */
export function Range({ label, value, min, max, step = 1, onChange, valueText, hint, testID }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; valueText: string; hint?: string; testID?: string }) {
  const w = useRef(1);
  const x0 = useRef(0);
  const live = useRef({ value, onChange });
  live.current = { value, onChange };
  const to = (x: number) => {
    const v = Math.min(max, Math.max(min, min + Math.round(((Math.min(Math.max(x, 0), w.current) / w.current) * (max - min)) / step) * step));
    if (v !== live.current.value) { live.current.onChange(v); void Haptics.selectionAsync().catch(() => undefined); }
  };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => { x0.current = e.nativeEvent.locationX; to(x0.current); },
    onPanResponderMove: (_, g) => to(x0.current + g.dx)
  })).current;
  const pct = `${((value - min) / (max - min)) * 100}%` as const;
  return (
    <View style={{ marginBottom: space.md }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={[type.label, { flex: 1 }]}>{label}</Text>
        <Text style={[type.h3, { fontVariant: ['tabular-nums'] }]} testID={testID ? `${testID}-out` : undefined}>{valueText}</Text>
      </View>
      <View nativeID={OWN_DRAG} {...pan.panHandlers} onLayout={(e) => { w.current = Math.max(1, e.nativeEvent.layout.width); }} testID={testID}
        accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ min, max, now: value, text: valueText }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(Math.min(max, Math.max(min, value + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
        style={{ height: TOUCH, justifyContent: 'center' }}>
        <View pointerEvents="none" style={{ height: 6, borderRadius: 3, backgroundColor: color.track }}>
          <View style={{ width: pct, height: 6, borderRadius: 3, backgroundColor: color.red }} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: pct, marginLeft: -12, width: 24, height: 24, borderRadius: 12, backgroundColor: color.white, borderWidth: 2, borderColor: color.red }} />
      </View>
      {hint ? <Small>{hint}</Small> : null}
    </View>
  );
}

/** A term's initials, drawn (the server takes no typed ones): once in the box, then one tap puts the same drawing on each term. */
export function InitialBox({ title, mine, busy, onSave, testID }: { title: string; mine: string | null; busy: boolean; onSave: (png: string) => void; testID?: string }) {
  const [own, setOwn] = useState(false);
  const [png, setPng] = useState<string | null>(null);
  if (mine && !own) return (<>
    <Pressable accessibilityRole="button" accessibilityLabel="Tap to initial" disabled={busy} onPress={() => onSave(mine)} style={s.reuse} testID={testID}>
      <Image source={{ uri: mine }} style={{ height: 72, width: '100%' }} resizeMode="contain" /><Text style={type.small}>{busy ? 'Saving' : 'Tap to initial'}</Text>
    </Pressable>
    <Button label="Draw different initials" variant="ghost" onPress={() => setOwn(true)} />
  </>);
  return (<>
    <SignaturePad label={`Your initials for ${title}`} hint="Your initials here" height={110} onSigned={setPng} />
    <Button label="Save initials" onPress={() => { if (png) onSave(png); }} busy={busy} disabled={!png} testID={testID} />
  </>);
}
