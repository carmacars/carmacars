import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { usePortalAct, type ActResult } from '@/api/portal';
import { useApp } from '@/app-state';
import { photoProblem, takePhoto, type Shot } from '@/native';
import { shotName } from '@/logic/field';
import { NOT_KEPT, queuePhoto, removePhoto, sendPhoto, useJobPhotos, waitingLine } from '@/photo-queue';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear } from '@/ui/kit';
import type { ClientCtx } from '../types';

// Parts the field counterparts share: the field icons, the server calls of this area (fns-sfield.ts), the website's
// useRun, Msg and PhotoPick (web/src/features/field-portal/Steps.tsx), the plate, and the job photo upload.

// ---------------------------------------------------------------- icons (web/src/features/field/icons.tsx)
const P = {
  pin: 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  camera: 'M3.5 8.5A1.5 1.5 0 0 1 5 7h2.5L9 4.5h6L16.5 7H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5zM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  cross: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  key: 'M14.5 9.5a4 4 0 1 1-1.2-2.8 4 4 0 0 1 1.2 2.8zM13.3 12.3L20 19M17 16l2-2M15 14l1.5-1.5',
  back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  receipt: 'M6 3.5h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5zM9 8h6M9 11.5h6M9 15h4',
  wrench: 'M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5zM14.5 6.5L17 4',
  alert: 'M12 4l9 16H3zM12 10v4.5M12 17.5v.01',
  help: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17v.01',
  search: 'M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM15.5 15.5l5 5',
  today: 'M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4M8 14l2 2 4-4',
  shifts: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 7.5V12l3 2',
  pay: 'M3.5 7h17v10h-17zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6.5 10v4M17.5 10v4',
  training: 'M3 9l9-4.5L21 9l-9 4.5zM7 11v4.5c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5V11M21 9v5',
  sales: 'M4 19.5h16M6.5 16v-4M11 16V8M15.5 16v-6M19.5 16V5',
  phone: 'M6.6 3.5h3l1.5 4-2 1.3a10.5 10.5 0 0 0 6.1 6.1l1.3-2 4 1.5v3A2 2 0 0 1 18.4 19.5 15.9 15.9 0 0 1 4.5 5.6a2 2 0 0 1 2.1-2.1z'
} as const;
export type IconName = keyof typeof P;
export function FdIcon({ name, size = 20, tint = color.ink }: { name: IconName; size?: number; tint?: string }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><Path d={P[name]} /></Svg>
    </View>
  );
}

// ---------------------------------------------------------------- server calls
/** fieldAct(action, p) of web/src/server/actions/field.ts (fns-sfield.ts 'sfield.act'). */
export function useField() {
  const act = usePortalAct();
  return {
    act: <T = Record<string, unknown>>(action: string, p: Record<string, unknown>) => act<T>('fn', 'sfield.act', { action, p }),
    fn: <T = unknown>(name: string, p: Record<string, unknown> = {}) => act<T>('fn', `sfield.${name}`, p)
  };
}
export type Res<T = unknown> = ActResult<T>;
/** The website's own sentence when the phone has no signal (the server never answered). */
export const NO_SIGNAL = 'No connection. Nothing was saved: try again when you have signal.';
export const failed = (r: { ok: false; code?: string; message: string }, offline = NO_SIGNAL) => (r.code === 'offline' ? offline : r.message);

/** A file to send with a step: a photo (JPEG) as base64, for fns-sfield.ts to hand to the website's action as a File. */
export interface Picked { name: string; type: string; b64: string }
const ready = async (s: Shot): Promise<Picked> => {
  // 2,048 px on the long side at JPEG 80, as the site's preparePhoto (web/src/features/field/queue.ts)
  const ctx = ImageManipulator.manipulate(s.uri);
  if (Math.max(s.width, s.height) > 2048) ctx.resize(s.width >= s.height ? { width: 2048 } : { height: 2048 });
  const out = await (await ctx.renderAsync()).saveAsync({ base64: true, compress: 0.8, format: SaveFormat.JPEG });
  return { name: 'photo.jpg', type: 'image/jpeg', b64: out.base64 ?? '' };
};

/** sendWork(action, p, file) of Steps.tsx: fieldWork with the step, its fields and the file. */
export function useWork() {
  const { fn } = useField();
  return (action: string, p: Record<string, unknown>, file: Picked | null) => fn('work', { action, p, file });
}

/** web useRun: busy, the answer line, and the page read again after a success (router.refresh()). */
export function useRun(ctx: ClientCtx) {
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (f: () => Promise<{ ok: boolean; message?: string; code?: string }>, done: string, after?: () => void) => {
    setPending(true); setMsg(null);
    let r: { ok: boolean; message?: string; code?: string };
    try { r = await f(); } catch { r = { ok: false, message: NO_SIGNAL }; }
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: r.code === 'offline' ? NO_SIGNAL : r.message ?? 'Not saved.' }); return; }
    setMsg({ ok: true, text: done });
    after?.();
    ctx.reload();
  };
  return { pending, msg, run, setMsg };
}

/** web Msg: the ok line with its check (role status) or the error line (role alert), with the phone's haptic. */
export function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  useEffect(() => {
    if (!m || Platform.OS === 'web') return;
    void Haptics.notificationAsync(m.ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => undefined);
  }, [m]);
  if (!m) return null;
  return (
    <Appear>
      <View accessibilityRole={m.ok ? 'text' : 'alert'} accessibilityLiveRegion={m.ok ? 'polite' : 'assertive'} style={s.msg}>
        {m.ok ? <FdIcon name="check" size={18} tint={color.ok} /> : null}
        <Text style={[type.body, { flex: 1, color: m.ok ? color.ok : color.red }]}>{m.text}</Text>
      </View>
    </Appear>
  );
}

/** web PhotoPick: a big tap area that takes a photo (or picks one; the web's PDF choice is a photo here). */
export function PhotoPick({ file, set, label = 'Take the photo', pdf = false, testId }: { file: Picked | null; set: (f: Picked | null) => void; label?: string; pdf?: boolean; testId?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const get = async (library: boolean) => {
    setErr(null);
    const r = await takePhoto({ library });
    if (!r.ok) { setErr(photoProblem(r)); return; }
    setBusy(true);
    try { set(await ready(r.shot)); } catch { setErr('The photo could not be read. Try again.'); } finally { setBusy(false); }
  };
  const choose = () => {
    if (!pdf) { void get(false); return; }
    Alert.alert(label, undefined, [{ text: 'Take a photo', onPress: () => void get(false) }, { text: 'Choose a photo', onPress: () => void get(true) }, { text: 'Cancel', style: 'cancel' }]);
  };
  const words = busy ? 'Getting the photo ready' : file ? 'Photo ready: tap to change' : label;
  return (
    <View style={{ marginBottom: space.md }}>
      <Pressable testID={testId} accessibilityRole="button" accessibilityLabel={words} accessibilityState={{ busy }} disabled={busy} onPress={choose}
        style={({ pressed }) => [s.photo, file && s.photoSet, pressed && { backgroundColor: color.field }]}>
        <FdIcon name={file ? 'check' : 'camera'} tint={file ? color.ok : color.ink} />
        <Text style={[type.button, { color: color.ink, flexShrink: 1 }]}>{words}</Text>
      </Pressable>
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red, marginTop: space.xs }]}>{err}</Text> : null}
    </View>
  );
}

/** A photo to a job's report (/api/field/upload, the app's field.photo route). A photo of a shot is kept on the phone and sent
 *  by itself (REQ-1321: with no signal too); one whose key the next step needs (raw) answers with it once it has arrived. */
export function useJobPhoto() {
  return async (job: string, f: { seq: number; shot: string; mode: 'raw' | 'photo'; library?: boolean }): Promise<{ ok: true; key: string } | { ok: false; message: string | null }> => {
    const r = await takePhoto({ library: f.library });
    if (!r.ok) return { ok: false, message: photoProblem(r) };
    const p = { job, seq: f.seq, shot: f.shot, fields: { taken_at: r.shot.takenAt, width: String(r.shot.width), height: String(r.shot.height) } };
    if (f.mode === 'photo') return (await queuePhoto(p, r.shot)) ? { ok: true, key: '' } : { ok: false, message: NOT_KEPT };
    return sendPhoto(p, r.shot);
  };
}
/** The photos of a job still on this phone: how many wait, and each one the server refused with its reason. */
export function PhotosWaiting({ job, style }: { job?: string; style?: object }) {
  const { online } = useApp();
  const q = useJobPhotos(job);
  if (!q.waiting.length && !q.refused.length) return null;
  return (
    <View testID="photos-waiting" accessibilityLiveRegion="polite" style={[{ marginVertical: space.sm }, style]}>
      {q.waiting.length ? <Text style={[type.small, { color: color.ink }]}>{waitingLine(q.waiting.length, online)}</Text> : null}
      {q.refused.map((x) => <Text key={x.id} accessibilityRole="alert" style={[type.small, { color: color.red }]}>{x.mode === 'add' ? 'A photo' : shotName(x.shot)}: {x.error} Take it again, or <Text accessibilityRole="button" onPress={() => removePhoto(x.id)} style={{ textDecorationLine: 'underline' }}>remove it</Text>.</Text>)}
    </View>
  );
}

/** The car's plate as on the car (web Plate). */
export function Plate({ plate }: { plate: string }) {
  return <View accessibilityLabel={`Plate ${plate.toUpperCase()}`} style={s.plate}><Text style={s.plateText}>{plate.toUpperCase()}</Text></View>;
}

/** The website's two-way toggle (fp-seg, fd-pick): pressed buttons in a row. */
export function Seg({ items, value, set, label }: { items: Array<[string, string, string?]>; value: string | null; set: (v: string) => void; label: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={s.seg}>
      {items.map(([v, l, tid]) => {
        const on = v === value;
        return <Pressable key={v} testID={tid} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={l} onPress={() => set(v)}
          style={[s.segBtn, on && { backgroundColor: color.black, borderColor: color.black }]}><Text style={[type.button, { color: on ? color.white : color.ink, textAlign: 'center' }]}>{l}</Text></Pressable>;
      })}
    </View>
  );
}

/** A tick line (fp-tick): a box and its words, the whole line pressable. */
export function Tick({ on, onPress, disabled, children, label, testID }: { on: boolean; onPress: () => void; disabled?: boolean; children: ReactNode; label: string; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !!disabled }} accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={[s.tick, on && { borderColor: color.ok, backgroundColor: color.okSoft }]}>
      <View style={[s.box, on && { backgroundColor: color.ok, borderColor: color.ok }]}>{on ? <FdIcon name="check" size={16} tint={color.white} /> : null}</View>
      <View style={{ flex: 1, flexShrink: 1 }}>{children}</View>
    </Pressable>
  );
}

/** A step block on a card (fp-step) with its heading. */
export function Step({ title, children, testID }: { title?: string; children: ReactNode; testID?: string }) {
  return <Appear style={s.step}><View testID={testID}>{title ? <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{title}</Text> : null}{children}</View></Appear>;
}

/** The done line with its check (fp-done). */
export function Done({ text, testID }: { text: string; testID?: string }) {
  return <View testID={testID} style={s.msg}><FdIcon name="check" size={18} tint={color.ok} /><Text style={[type.body, { color: color.ok, flex: 1, fontFamily: font.semi }]}>{text}</Text></View>;
}

export const s = StyleSheet.create({
  msg: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginVertical: space.xs },
  photo: { minHeight: TOUCH + 24, borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.quiet, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.md },
  photoSet: { borderStyle: 'solid', borderColor: color.ok, backgroundColor: color.okSoft },
  plate: { alignSelf: 'flex-start', borderWidth: 1.5, borderColor: color.ink, borderRadius: radius.badge, paddingHorizontal: space.sm, paddingVertical: 2, backgroundColor: color.white },
  plateText: { fontFamily: font.displayHeavy, fontSize: 14, letterSpacing: 1, color: color.ink },
  seg: { flexDirection: 'row', gap: space.sm, marginBottom: space.md },
  segBtn: { flex: 1, minHeight: TOUCH, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm },
  tick: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TOUCH + 8, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.sm },
  box: { width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  step: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingTop: space.md, marginTop: space.md }
});
