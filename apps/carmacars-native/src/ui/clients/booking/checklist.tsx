import { stop as oneStop } from '../../../logic/stop';
import { useHoldsScreen } from '@/push/busy';
import { Icon } from '@/ui/icons';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useApp } from '@/app-state';
import { fileBlob, locate, photoProblem, takePhoto } from '@/native';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Chip, Field, Notice, Pair, Wrap } from '@/ui/kit';
import { SignaturePad } from '@/ui/inputs';
import { useKept } from '@/ui/use-kept';
import { money } from '@/logic/format';
import { closeupSeq, nextDamage } from '@/logic/field';
import type { ClientComp } from '../types';
import { NOT_KEPT, queuePhotos, useJobPhotos } from '@/photo-queue';
import { pickMedia, pickVideo } from '@/ui/account/media';
import { PhotosWaiting } from '../sfield/parts';
import { B, Fold, Hint, Label, Radios, Select, Small, pickPhoto, useCall, useRun } from './parts';
import { AddonTicks } from '../sfield/Steps';
import { CarDiagram, ResolveDeposit, ResolveIdentity, StaffIdentity, type Resolve } from './ready-resolve';
import { LateReturnChoice, ReusePreview, SkipPhotos, type PreviewItem } from './handover';
import { RETURN_SURE, isReturnDoubt, CLEAN_CHOICES, CLEAN_FEE, CLEAN_SEQ0, CLEAN_SHOTS, NO_CHOICE, afterReturnText, choicePayload, choiceProblem, cleanMissing, decisionText, depositAutoText, mergeAnswers, odometerDoubt, prefill, sourceHint, stillNeeded,
  type DepositAuto, type HandoverDefaults, type LateChoice, type LateReturn, type Part } from './rules';

// The native counterpart of web/src/features/field/Checklist.tsx#Checklist: the check-in or check-out on one screen,
// each part in the order it is done with a tick once complete, the answers saved to the server as they are given
// (save_report), each photo sent as it is taken, and the one button at the bottom that says what is still needed.
// The database completes the handover or the return (complete_handover, complete_return) and refuses anything missing.
type Report = {
  odometer_km?: number; fuel_pct?: number; keys_count?: number; licence_seen?: boolean; card_seen?: boolean; renter_present?: boolean; unattended?: boolean;
  cleanliness?: string; odour?: boolean; belongings_found?: string; notes?: string; renter_signature_ref?: string; staff_signature_ref?: string;
  clean_description?: string; clean_video_ref?: string; renter_declined_to_sign?: boolean; renter_decline_reason?: string; car_diagram?: Record<string, unknown>; fuel_or_charge_ok?: boolean; odometer_confirmed?: boolean;
};
type FieldDamage = { label: string; location: string; description: string; kind?: string | null; size_cm?: number | null; position?: { x: number; y: number } | null; is_new?: boolean };
type Damage = { label: string; location: string; description: string; kind: string; size_cm: number | null; position: { x: number; y: number } | null; is_new: boolean };
interface FieldJob {
  job: { id: string; status: string; booking_id: string | null };
  report_kind: 'pickup' | 'return' | 'ready' | null; details_later?: boolean;
  vehicle: { plate: string | null; odometer_km: number | null };
  now?: string;
  booking: null | { booking_number: string; pickup_at?: string; unattended: boolean; km_allowance_total: number | null; booking_type: string; renter: { name: string } | null;
    drivers: Array<{ name: string; role: string; licence_number: string | null; licence_class: string | null; licence_expiry: string | null }>; card: { last4: string | null } | null; extras: string[];
    addons?: Array<{ name: string; quantity: number }>; addon_ticks?: Array<{ id: string; name: string; quantity: number; note: string | null; ticked: boolean; ticked_at: string | null; ticked_by: string | null }>; prepaid_fuel?: boolean };
  id_check?: { match: boolean } | null;
  ready: null | { identity: boolean; coverage: boolean; drivers_accepted: boolean; calendar: boolean; deposit: string; signed?: boolean;
    deposit_link?: { texted_at: string | null; emailed_at?: string | null; opened_at: string | null; error: string | null } | null; deposit_auto?: DepositAuto | null };
  tracker: { installed: boolean; reported_at: string | null; reporting: boolean; override?: unknown };
  resolve?: Resolve | null;
  shots: Array<{ seq: number; shot: string; guide: string | null }>;
  report: null | { odometer_km: number | null; fuel_pct: number | null; keys_count: number | null; cleanliness: string | null; photos: Array<{ seq: number; shot?: string; storage_path?: string }>; [k: string]: unknown; damages: FieldDamage[] };
  pickup: null | { odometer_km: number | null; fuel_pct: number | null; keys_count: number | null; damages: FieldDamage[] };
  baseline_damages: FieldDamage[]; defaults?: HandoverDefaults | null; late?: (LateReturn & { late?: boolean }) | null;
}
const LOCATIONS = ['front bumper', 'hood', 'windshield', 'roof', 'left front door', 'left rear door', 'left side', 'right front door', 'right rear door', 'right side', 'rear bumper', 'trunk', 'wheel or tire', 'mirror', 'interior', 'other'];
const KINDS = ['scratch', 'dent', 'chip', 'crack', 'scuff', 'stain', 'tear', 'other'];
const OLD_CLEAN: Record<string, string> = { needs_cleaning: 'cleaning', pet_hair: 'pet' };
const OFFLINE = 'Not sent: no connection, or the server did not answer. Your answers are kept on this phone: press again.';
const shotName = (s: string) => s.replace(/_/g, ' ');
const linkWhen = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
/** What the server already has of a started report, beside the readings. */
const KEPT = ['licence_seen', 'card_seen', 'renter_signature_ref', 'staff_signature_ref', 'notes', 'odour', 'belongings_found', 'car_diagram'] as const;
const strip = (r: Report) => { const o: Record<string, unknown> = { ...r }; for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === '') delete o[k]; return o; };
type Raw = { ok?: boolean; key?: string; message?: string };

const Mark = ({ ok }: { ok: boolean | undefined }) => (
  <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: ok ? color.ok : color.red }}>
    <Svg viewBox="0 0 16 16" width={14} height={14}><Path d={ok ? 'M3.5 8.5l3 3 6-7' : 'M4 4l8 8M12 4l-8 8'} fill="none" stroke={color.white} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></Svg>
  </View>
);
const CheckRow = ({ ok, text, children }: { ok: boolean | undefined; text: string; children?: ReactNode }) => (
  <View style={{ marginBottom: space.sm }}>
    <View accessible accessibilityLabel={`${text}: ${ok ? 'yes' : 'no'}`} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}><Mark ok={ok} /><Text style={[type.body, { flex: 1, color: color.ink }]}>{text}</Text></View>
    {children}
  </View>
);
function Tick({ label, on, set, testID }: { label: string; on: boolean; set: (v: boolean) => void; testID: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={() => set(!on)}
      style={{ minHeight: TOUCH + 8, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: on ? color.ok : color.line, backgroundColor: on ? color.okSoft : color.white, marginBottom: space.sm }}>
      <View style={{ width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: on ? color.ok : color.muted, backgroundColor: on ? color.ok : color.white, alignItems: 'center', justifyContent: 'center' }}>{on ? <Icon name="tick" size={16} tint={color.white} /> : null}</View>
      <Text style={[type.body, { flex: 1, color: color.ink }]}>{label}</Text>
    </Pressable>
  );
}
function Stepper({ label, value, set }: { label: string; value: number; set: (v: number) => void }) {
  return (
    <View style={{ marginBottom: space.md }}><Label>{label}</Label>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Button label="−" variant="outline" onPress={() => set(Math.max(0, value - 1))} hint="One fewer" style={{ width: 64 }} />
        <Text testID="keys" accessibilityLiveRegion="polite" style={[type.h2, { minWidth: 32, textAlign: 'center' }]}>{value}</Text>
        <Button label="+" variant="outline" onPress={() => set(Math.min(9, value + 1))} hint="One more" style={{ width: 64 }} testID="keys-more" />
      </View>
    </View>
  );
}
const FUEL_MARKS: Record<number, string> = { 0: 'E', 2: '1/4', 4: '1/2', 6: '3/4', 8: 'F' };
function Fuel({ value, set }: { value: number | undefined; set: (v: number) => void }) {
  const eighths = value === undefined ? 8 : Math.round(value / 12.5);
  return (
    <View style={{ marginBottom: space.md }}>
      <Label>Fuel or charge</Label>
      <Text testID="fuel-value" style={[type.h3, { marginBottom: space.sm }]}>{value === undefined ? 'Tap the level' : `${eighths === 8 ? 'Full' : eighths === 0 ? 'Empty' : `${eighths}/8`}  ${Math.round(eighths * 12.5)}%`}</Text>
      <View testID="fuel" accessibilityRole="adjustable" accessibilityLabel="Fuel or charge" accessibilityValue={{ text: value === undefined ? 'not set' : `${eighths} eighths, ${Math.round(eighths * 12.5)}%` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => set(Math.round(Math.max(0, Math.min(8, eighths + (e.nativeEvent.actionName === 'increment' ? 1 : -1))) * 12.5))}
        style={{ flexDirection: 'row', gap: 4 }}>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
          <Pressable key={n} onPress={() => set(Math.round(n * 12.5))} accessibilityElementsHidden importantForAccessibility="no"
            style={{ flex: 1, height: TOUCH, borderRadius: 6, backgroundColor: value !== undefined && n <= eighths && (n > 0 || eighths === 0) ? (eighths <= 2 ? color.red : color.ink) : color.track, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 2 }}>
            {FUEL_MARKS[n] ? <Text style={{ fontSize: 10, color: value !== undefined && n <= eighths && (n > 0 || eighths === 0) ? color.white : color.muted }}>{FUEL_MARKS[n]}</Text> : null}
          </Pressable>))}
      </View>
    </View>
  );
}
function Sign({ who, label, done, sign }: { who: 'renter' | 'staff'; label: string; done: boolean; sign: (who: 'renter' | 'staff', png: string) => Promise<void> }) {
  const [png, setPng] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (done) return <Text testID={`signed-${who}`} style={[type.body, { color: color.ok, marginBottom: space.sm }]}>✓ {label}: signed</Text>;
  return (
    <View testID={`sign-${who}`}>
      <SignaturePad label={label} onSigned={setPng} />
      <Button label={busy ? 'Saving' : 'Use this signature'} variant="outline" busy={busy} disabled={!png} hint={!png ? 'Draw or choose the picture first' : undefined} testID={`use-${who}`}
        onPress={() => { if (!png) return; setBusy(true); setErr(null); void sign(who, png).catch((e: unknown) => setErr(e instanceof Error ? e.message : 'Not saved.')).finally(() => setBusy(false)); }} />
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
}

export const Checklist: ClientComp<{ j: FieldJob; back?: string; backLabel?: string; here?: { signNow: string; self: string } }> = ({ p, ctx }) => {
  useHoldsScreen();
  const { api } = useApp();
  const { fn } = useCall();
  const { j, back = '/staff/field', backLabel = 'Back to my jobs' } = p;
  const where = useRef<{ latitude: number; longitude: number } | null>(null);
  useEffect(() => { void locate().then((f) => { if (f) where.current = { latitude: f.lat, longitude: f.lng }; }); }, []);
  const pickup = j.report_kind === 'pickup';
  const jobId = j.job.id;
  const later = Boolean(j.details_later);
  const unattended = Boolean(j.booking?.unattended) || later;
  const at = p.here ?? { signNow: `/staff/field/jobs/${jobId}/sign-now`, self: `/staff/field/jobs/${jobId}` };
  // kept on this phone and on the server: a call or a closed app in the middle loses no tick and no signature
  const [start] = useState<Report>(() => {
    const pre: Report = prefill(j.defaults, pickup ? 'pickup' : 'return', !unattended);
    const server: Report = j.report ? { odometer_km: j.report.odometer_km ?? undefined, fuel_pct: j.report.fuel_pct ?? undefined, keys_count: j.report.keys_count ?? undefined, cleanliness: j.report.cleanliness ?? undefined,
      ...Object.fromEntries(KEPT.map((k) => [k, j.report?.[k] ?? undefined])) } : {};
    const merged = mergeAnswers<Report>(pre, server);
    if (merged.cleanliness && OLD_CLEAN[merged.cleanliness]) merged.cleanliness = OLD_CLEAN[merged.cleanliness];
    return merged;
  });
  const [r, setR, dropKept] = useKept<Report>(`job.${jobId}.${j.report_kind}`, start);
  const [damages, setDamages] = useState<Damage[]>(() => (j.report?.damages ?? []).map((d) => ({ ...d, kind: d.kind ?? 'other', size_cm: d.size_cm ?? null, position: d.position ?? null, is_new: d.is_new ?? true })));
  const [stop, setStop] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [timeDoubted, setTimeDoubted] = useState(false);
  const [here, setHere] = useState(false);
  const [tip, setTip] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [lateChoice, setLateChoice] = useState<LateChoice>(NO_CHOICE);
  const [pending, run] = useRun();
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved' | 'phone'>('idle');
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  // the photos sent from this phone (seq), and how many are still on their way
  const [arrived, setArrived] = useState<Set<number>>(new Set());
  const [sending, setSending] = useState(0);
  const onServer = useMemo(() => new Set((j.report?.photos ?? []).map((x) => x.seq)), [j.report]);
  const has = (seq: number) => onServer.has(seq) || arrived.has(seq);
  const set = (x: Partial<Report>) => setR((s) => ({ ...s, ...x }));
  const ready = j.ready;
  // REQ-1367: the match at the top of the job answers the two questions about the person here
  const matched = !!j.id_check?.match && r.renter_present === undefined;
  useEffect(() => { if (matched) setR((s) => ({ ...s, renter_present: s.renter_present ?? true })); }, [matched, setR]);
  const res = j.resolve ?? null;
  const fieldAct = <T,>(action: string, x: Record<string, unknown>) => fn<T>('booking.fieldAct', { action, p: x });
  const save = (extra: Record<string, unknown> = {}) => fieldAct('save_report', { job: jobId, report: { ...strip(r), ...extra } });
  const send = (answers: Report) => { setSaved('saving'); void fieldAct('save_report', { job: jobId, report: strip(answers) }).then((x) => { setSaved(x.ok ? 'saved' : x.code === 'network' ? 'phone' : 'idle'); setSaveMsg(x.ok || x.code === 'network' ? null : x.message); }); };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => send(r), 1200);
    return () => clearTimeout(t);
  }, [r]); // eslint-disable-line react-hooks/exhaustive-deps
  const block = (reason: string) => run(async () => {
    const x = await fieldAct('block_handover', { job: jobId, reason });
    setStop(x.ok ? `${reason}. CarmaCars has an urgent task.` : x.code === 'network' ? `${reason}. No connection: the office was not told yet.` : `${reason}. ${x.message}`);
  });
  // one file to the field upload (the web's /api/field/upload); the key it answers names it on the report
  const uploadOne = async (o: { seq: number; shot: string; mode: 'photo' | 'raw'; file: { name: string; type: string; b64: string }; damage_label?: string | null }) => {
    setSending((n) => n + 1);
    try {
      const x = (await fn('booking.fieldUpload', { file: o.file, job: jobId, seq: o.seq, shot: o.shot, mode: o.mode, taken_at: new Date().toISOString(), damage_label: o.damage_label ?? undefined, ...(where.current ?? {}) })) as Raw;
      if (!x.ok) throw new Error(x.message ?? 'The upload was refused.');
      if (o.mode === 'photo') setArrived((s) => new Set(s).add(o.seq));
      return x.key ?? '';
    } finally { setSending((n) => n - 1); }
  };
  const photo = async (seq: number, shot: string, damage_label?: string) => {
    const x = await pickPhoto({ camera: true, name: `${seq}-${shot}.jpg` });
    if (!x.ok) { if (x.message) setTip(x.message); return; }
    setTip(null);
    try { await uploadOne({ seq, shot, mode: 'photo', file: { name: x.file.name, type: x.file.type, b64: x.file.b64 }, damage_label }); } catch (e) { setMsg(e instanceof Error ? e.message : OFFLINE); }
  };
  // photos of the car in any order (REQ-1370): kept on the phone and sent in the background, also after the app was closed
  const q = useJobPhotos(jobId);
  const [adding, setAdding] = useState(false);
  const place = () => ({ taken_at: new Date().toISOString(), ...(where.current ? { latitude: String(where.current.latitude), longitude: String(where.current.longitude) } : {}) });
  const addPhotos = async (camera: boolean) => {
    setTip(null); setAdding(true);
    try {
      if (!camera) { const x = await pickMedia(24, false); if (!x.ok) setTip(x.message); else if (!(await queuePhotos(jobId, place(), x.files))) setTip(NOT_KEPT); return; }
      for (;;) {
        const p = await takePhoto();
        if (!p.ok) { setTip(photoProblem(p)); return; }
        if (!(await queuePhotos(jobId, place(), [p.shot]))) { setTip(NOT_KEPT); return; }
        if (Platform.OS === 'web') return; // the preview has no camera to close
        await new Promise((done) => setTimeout(done, 700)); // the iPhone drops a camera asked for while the last one still slides away
      }
    } finally { setAdding(false); }
  };
  const cleanVideo = async () => {
    setTip(null);
    const x = await pickVideo();
    if (!x.ok) { if (x.message) setTip(x.message); return; }
    if ((await fileBlob(x.file.uri)).size > 40 * 1024 * 1024) { setTip('The video must be under 40 MB: keep it short (15 to 30 seconds).'); return; }
    setSending((n) => n + 1);
    const y = await api.upload('field.photo', { id: jobId }, x.file, { ...place(), seq: '950', shot: 'clean_video', mode: 'raw' });
    setSending((n) => n - 1);
    if (y.ok && y.data.key) set({ clean_video_ref: y.data.key }); else setTip(y.ok ? 'The video was not sent.' : y.message);
  };
  const sign = async (who: 'renter' | 'staff', png: string) => {
    const seq = who === 'renter' ? 900 : 901;
    const k = await uploadOne({ seq, shot: `signature_${who}`, mode: 'raw', file: { name: `${seq}-signature_${who}.png`, type: 'image/png', b64: png.replace(/^data:[^,]*,/, '') } });
    set(who === 'renter' ? { renter_signature_ref: k } : { staff_signature_ref: k });
  };
  // REQ-684: the other side's photos, odometer and fuel for what is still blank
  const [reusing, runReuse] = useRun();
  const [prev, setPrev] = useState<{ items: PreviewItem[]; from: string; readings: string } | null>(null);
  const [reuseMsg, setReuseMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const showPreview = () => runReuse(async () => {
    setReuseMsg(null);
    const x = (await fn('booking.fieldReuse', { job: jobId, preview: true })) as Raw & { booking_number?: string | null; odometer_km?: number | null; fuel_pct?: number | null; items?: Array<{ i: number; shot: string; ok: boolean; url?: string | null }>; left?: number };
    if (!x.ok || !x.items) { setReuseMsg({ ok: false, text: x.message ?? 'Nothing to reuse.' }); return; }
    setPrev({ items: x.items.map((m) => ({ i: m.i, ok: m.ok, url: m.url, label: shotName(m.shot) })), from: j.report_kind === 'return' ? 'this booking\'s check-in' : `the last check-out${x.booking_number ? ` (${x.booking_number})` : ''}`,
      readings: `Odometer ${typeof x.odometer_km === 'number' ? `${x.odometer_km.toLocaleString('en-CA')} km` : 'not recorded'}, fuel ${typeof x.fuel_pct === 'number' ? `${x.fuel_pct}%` : 'not recorded'}.${x.left ? ` ${x.left} shots would still be yours to take.` : ''}` });
  });
  const reuse = () => runReuse(async () => {
    setReuseMsg(null);
    const x = (await fn('booking.fieldReuse', { job: jobId })) as Raw & { added?: number; left?: number; odometer_km?: number | null; fuel_pct?: number | null; note?: string };
    if (!x.ok) { setReuseMsg({ ok: false, text: x.message ?? 'Nothing to reuse.' }); return; }
    set({ ...(r.odometer_km ? {} : typeof x.odometer_km === 'number' ? { odometer_km: x.odometer_km } : {}), ...(r.fuel_pct !== undefined ? {} : typeof x.fuel_pct === 'number' ? { fuel_pct: x.fuel_pct } : {}), notes: [r.notes, x.note].filter(Boolean).join(' ').slice(0, 1000) });
    setPrev(null);
    setReuseMsg({ ok: true, text: `${x.added} photo${x.added === 1 ? '' : 's'} added.${x.left ? ` ${x.left} still to take.` : ''} Check the odometer and fuel.` });
    ctx.reload();
  });

  const count = new Set([...(j.report?.photos ?? []).filter((x) => x.shot !== 'damage_closeup' && !x.shot?.startsWith('clean_')).map((x) => x.storage_path ?? String(x.seq)), ...q.added]).size + q.waiting.filter((x) => x.mode === 'add').length;
  const closeupsMissing = damages.filter((d) => d.is_new && !has(closeupSeq(d.label)));
  const cleanPhotos = CLEAN_SHOTS.filter((_, i) => has(CLEAN_SEQ0 + i)).length;
  const cleanNeed = pickup ? null : cleanMissing(r.cleanliness, cleanPhotos, r.clean_description);
  const oldDamages = pickup ? j.baseline_damages : j.pickup?.damages ?? [];
  const newDamage = damages.some((d) => d.is_new);
  const late = !pickup && !later && j.late?.late ? j.late : null;
  const lateProblem = late ? choiceProblem(lateChoice, late) : null;
  const depositOk = Boolean(ready && ['taken', 'waived', 'none', 'pending'].includes(ready.deposit));
  const noExtraDrivers = Array.isArray(j.booking?.drivers) && j.booking!.drivers.filter((d) => d.role !== 'renter').length === 0;
  const readyItems = ready ? [ready.signed !== false, ready.identity, ready.coverage, ready.drivers_accepted, ready.calendar, depositOk] : [];
  const readyOk = Boolean(ready && readyItems.every(Boolean));
  // REQ-1300: a reading that cannot be right is confirmed first, as on the website
  const doubt = odometerDoubt({ kind: pickup ? 'pickup' : 'return', km: r.odometer_km, last: pickup ? j.vehicle.odometer_km : j.pickup?.odometer_km,
    days: j.now && j.booking?.pickup_at ? (Date.parse(j.now) - Date.parse(j.booking.pickup_at)) / 86_400_000 : 1 });
  const never = !pickup && doubt?.kind === 'below';
  const odoOk = (r.odometer_km ?? 0) > 0 && !(doubt && (!r.odometer_confirmed || never));
  const addonsOk = !pickup || (j.booking?.addon_ticks ?? []).every((a) => a.ticked);
  const readingsOk = odoOk && r.fuel_pct !== undefined && (r.keys_count ?? 0) >= 1 && addonsOk && (pickup || Boolean(r.cleanliness));
  const atCarOk = r.renter_present === true && r.licence_seen === true && (r.card_seen === true || j.booking?.booking_type === 'owner' || !j.booking?.card);
  const signOk = pickup ? Boolean((unattended || r.renter_signature_ref) && r.staff_signature_ref)
    : Boolean(r.staff_signature_ref) && (later || Boolean(r.renter_signature_ref || (r.renter_declined_to_sign && (r.renter_decline_reason ?? '').trim()) || r.renter_present === false));
  const trackerOk = Boolean(j.tracker.reporting || j.tracker.override);
  const renterToSign = pickup ? !unattended && !r.renter_signature_ref : !later && !(r.renter_signature_ref || (r.renter_declined_to_sign && (r.renter_decline_reason ?? '').trim()) || r.renter_present === false);
  const complete = () => run(async () => {
    setMsg(null);
    if (lateProblem) { setMsg(lateProblem); return; }
    if (pickup) {
      const x = await fieldAct<{ booking_status: string }>('complete_handover', { job: jobId, report: { ...strip(r), fuel_or_charge_ok: r.fuel_or_charge_ok ?? (r.fuel_pct ?? 0) >= 80, unattended, renter_present: unattended ? false : r.renter_present } });
      if (!x.ok) { setMsg(x.code === 'network' ? OFFLINE : x.message); return; }
      dropKept();
      setDone(later ? 'Check-in details saved. The task is closed.' : 'Checked in. The rental has started; the renter gets the photo report by email.');
    } else {
      const choice = late ? choicePayload(lateChoice, late) : null;
      const x = await fieldAct<{ booking_status: string; late?: { status?: string; problem?: string } | null }>('complete_return', { job: jobId, report: { ...strip(r), ...(choice ? { late_choice: choice } : {}), ...(here ? { return_confirmed: true } : {}) } });
      if (!x.ok) { setMsg(x.code === 'network' ? OFFLINE : x.message); if (isReturnDoubt(x.message)) setTimeDoubted(true); return; }
      dropKept();
      setDone(later ? 'Check-out details saved. The kilometre and fuel charges follow the readings; Fleet reviews the photos.'
        : `Checked out. The kilometre and fuel charges are on the return statement; Fleet reviews the photos.${afterReturnText(x.data.late)} The deposit is not given back today: Finance settles it once tolls and tickets have had time to come in (about 7 days), and any damage you marked keeps it held.`);
    }
  });

  const dep = ready?.deposit;
  const autoText = ready?.deposit_auto ? depositAutoText(ready.deposit_auto, linkWhen, (c) => money(c)) : null;
  const parts: Array<Part & { body: ReactNode; skip?: boolean }> = [
    { id: 'ready', title: 'Ready check', ok: readyOk, need: 'Ready check', skip: !pickup || later, body: (
      <View>
        <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.sm }}><Mark ok={readyOk} /><Text style={[type.body, { flex: 1 }]}><B>{readyOk ? 'Ready: the car may be released' : readyItems.length ? `${readyItems.filter((x) => !x).length} of ${readyItems.length} to fix before the car is released` : 'The ready check could not be read'}</B>{!readyOk ? ' Fix each red line below, then press Check again.' : ''}</Text></View>
        <Fold summary="The six checks" open={!readyOk} testID="ready-open"><View testID="ready-check">
          <CheckRow ok={ready ? ready.signed !== false : false} text={ready?.signed === false ? 'Awaiting signature: the renter has not signed the rental agreement' : 'Rental agreement signed'}>
            {ready?.signed === false && res ? <View testID="fix-signature"><Button label="Sign now on this device" onPress={() => ctx.open(at.signNow)} testID="fix-sign-now" /><Hint>The renter signs on screen with the e-signature. A signature on paper is not accepted.</Hint></View> : null}</CheckRow>
          <CheckRow ok={ready?.identity} text="Identity verified for every driver">
            {ready && !ready.identity && res?.drivers && j.job.booking_id ? <Fold summary="Use the ID check at the top. Reader could not read it? Type it here" testID="fix-identity-open"><ResolveIdentity job={jobId} booking={j.job.booking_id} r={res} reload={ctx.reload} /></Fold> : null}</CheckRow>
          <CheckRow ok={ready?.coverage} text="Coverage confirmed">{ready && !ready.coverage ? <Hint>Coverage is confirmed by the office. Call CarmaCars; it shows here as soon as it is done.</Hint> : null}</CheckRow>
          <CheckRow ok={ready?.drivers_accepted} text={noExtraDrivers ? 'No additional drivers' : 'Additional drivers accepted'}>
            {ready && !ready.drivers_accepted ? <Button label="Sign now on this device (additional driver)" variant="outline" onPress={() => ctx.open(at.signNow)} testID="fix-driver-sign" /> : null}</CheckRow>
          <CheckRow ok={ready?.calendar} text="The booking holds the calendar">{ready && !ready.calendar ? <Hint>The office turns the calendar on for this booking. Call CarmaCars.</Hint> : null}</CheckRow>
          <CheckRow ok={depositOk} text={`Deposit: ${dep === 'taken' ? 'taken' : dep === 'waived' ? 'waived by an Admin' : dep === 'declined' ? 'declined' : dep === 'none' ? 'none on this booking' : dep === 'pending' ? `still owed${res ? ` (${money(res.deposit_cents)})` : ''}: the car may go, the renter is asked for it each morning` : 'not taken yet'}`}>
            {ready && !depositOk ? <Small testID="ready-deposit-missing" style={{ fontFamily: font.semi, color: color.ink }}>No deposit yet: take it now.</Small> : null}
            {autoText ? <Small testID="ready-deposit-auto">{autoText}</Small> : null}
            {ready && !depositOk && ready.deposit_link ? <Small testID="ready-deposit-link">{(ready.deposit_link.emailed_at ?? ready.deposit_link.texted_at)
              ? `The deposit link was ${ready.deposit_link.emailed_at ? 'emailed' : 'texted'} ${linkWhen((ready.deposit_link.emailed_at ?? ready.deposit_link.texted_at)!)}${ready.deposit_link.opened_at ? ` and opened ${oneStop(linkWhen(ready.deposit_link.opened_at))}` : ', not opened yet.'}`
              : ready.deposit_link.error ? `The deposit link was not sent: ${ready.deposit_link.error}.` : ''}</Small> : null}
            {ready && !depositOk && res && j.booking && j.job.status === 'in_progress' ? <ResolveDeposit job={jobId} number={j.booking.booking_number} r={res} declined={dep === 'declined'} back={at.self} ctx={ctx} /> : null}</CheckRow>
          <Button label="Check again" variant="outline" onPress={ctx.reload} testID="ready-refresh" />
          {ready && !readyOk ? <Button label="Stop: do not release the car" onPress={() => block('The ready check failed')} /> : null}
        </View></Fold>
      </View>) },
    { id: 'person', title: 'Renter, licence and card', ok: atCarOk, need: 'Renter, licence and card', skip: !pickup || unattended, body: (
      <View>
        <Text style={[type.h3, { marginBottom: space.sm }]}>{j.booking?.renter?.name}</Text>
        <Tick label="This is the renter named on the booking" on={r.renter_present === true} set={(v) => set({ renter_present: v })} testID="tick-renter" />
        <Tick label="I checked the original licence: the name and photo match, and it is not expired" on={r.licence_seen === true} set={(v) => set({ licence_seen: v })} testID="tick-licence" />
        {(j.booking?.drivers ?? []).map((d) => <Small key={d.name}><B>{d.name}</B> · licence {d.licence_number ?? ''} · class {d.licence_class ?? ''} · expires {d.licence_expiry ?? ''}</Small>)}
        {j.job.booking_id ? <StaffIdentity booking={j.job.booking_id} call="field_read" ctx={ctx} onChecked={(c) => { if (c.outcome === 'match' && c.results.face !== 'not_checked' && c.results.name === 'match') set({ licence_seen: true }); }} /> : null}
        {j.booking?.booking_type !== 'owner' && j.booking?.card ? <Tick label={`I have seen the physical card ${j.booking.card.last4 ? `ending in ${j.booking.card.last4} ` : ''}in the renter's name`} on={r.card_seen === true} set={(v) => set({ card_seen: v })} testID="tick-card" /> : null}
        <Fold summary="Something is wrong" testID="person-wrong">
          <Small style={{ marginBottom: space.sm }}>Each of these stops the handover and tells the office at once.</Small>
          <Button label="This is not the renter" variant="outline" onPress={() => block('The person is not the renter on the booking')} />
          <Button label="The licence does not match or has expired" variant="outline" onPress={() => block('The licence does not match or has expired')} />
          {j.booking?.booking_type !== 'owner' && j.booking?.card ? <Button label="The card was not shown" variant="outline" onPress={() => block('The Card on File was not shown')} /> : null}
          <Button label="The renter seems unfit to drive" variant="outline" onPress={() => block('The renter seems unfit to drive')} />
        </Fold>
      </View>) },
    { id: 'readings', title: pickup ? 'Odometer, fuel and keys' : 'Odometer, fuel, keys and cleanliness', ok: readingsOk,
      need: !odoOk ? 'Odometer' : r.fuel_pct === undefined ? 'Fuel or charge' : (r.keys_count ?? 0) < 1 ? 'Keys' : !addonsOk ? 'Add-ons' : 'Cleanliness', body: (
      <View>
        <Field label="Odometer (km)" keyboardType="number-pad" value={r.odometer_km ? String(r.odometer_km) : ''} onChangeText={(x) => set({ odometer_km: Number(x.replace(/\D/g, '')) || undefined, odometer_confirmed: undefined })} testID="odometer"
          help={sourceHint('odometer', j.defaults, r.odometer_km) ?? (pickup ? (j.vehicle.odometer_km ? `Last reading: ${j.vehicle.odometer_km.toLocaleString('en-CA')} km` : undefined) : (j.pickup?.odometer_km ? `At pickup: ${j.pickup.odometer_km.toLocaleString('en-CA')} km` : undefined))} />
        {never ? <Small style={{ color: color.red }}>{doubt!.text} Check the dash.</Small> : null}
        {doubt && !never ? <Tick label={`${doubt.text} I checked the dash: it is right.`} on={Boolean(r.odometer_confirmed)} set={(v) => set({ odometer_confirmed: v })} testID="odo-confirm" /> : null}
        {!pickup && j.pickup?.odometer_km && r.odometer_km && !doubt ? <Small style={{ marginBottom: space.sm }}>Driven: {r.odometer_km - j.pickup.odometer_km} km{j.booking?.km_allowance_total ? ` of ${j.booking.km_allowance_total} km included` : ''}</Small> : null}
        <Fuel value={r.fuel_pct} set={(v) => set({ fuel_pct: v })} />
        {sourceHint('fuel', j.defaults, r.fuel_pct) ? <Hint>{sourceHint('fuel', j.defaults, r.fuel_pct)}</Hint> : null}
        {!pickup && j.pickup?.fuel_pct != null && r.fuel_pct !== undefined ? <Small style={{ marginBottom: space.sm }}>At pickup: {j.pickup.fuel_pct}%. Difference: {r.fuel_pct - (j.pickup.fuel_pct ?? 0)}%.</Small> : null}
        <Stepper label={pickup ? 'Keys and fobs handed over' : `Keys returned${j.pickup?.keys_count ? ` (${j.pickup.keys_count} handed over)` : ''}`} value={r.keys_count ?? 0} set={(v) => set({ keys_count: v })} />
        {sourceHint('keys', j.defaults, r.keys_count) ? <Hint>{sourceHint('keys', j.defaults, r.keys_count)}</Hint> : null}
        {!pickup ? <>
          <Radios label="How is the car?" value={r.cleanliness ?? ''} options={CLEAN_CHOICES.map(([v, l]) => [v, l] as [string, string])} onChange={(v) => set({ cleanliness: v, odour: v === 'heavy' || v === 'smoking' })} />
          {r.cleanliness && r.cleanliness !== 'clean' ? <Small testID="clean-next">Before any cleaning: take the evidence photos and describe it under Cleanliness evidence. {CLEAN_FEE[r.cleanliness] ? `${CLEAN_FEE[r.cleanliness]![0]!.toUpperCase()}${CLEAN_FEE[r.cleanliness]!.slice(1)} is drafted for Fleet, then Finance, to review.` : ''}</Small> : null}
        </> : null}
        {pickup ? (j.booking?.addon_ticks?.length ? <><AddonTicks addons={j.booking.addon_ticks} ctx={ctx} />{j.booking.prepaid_fuel ? <Small>Prepaid fuel: no fuel charge at the return.</Small> : null}</>
          : j.booking?.addons?.length ? <Small testID="checklist-addons">Add-ons to put in the car: {j.booking.addons.map((a) => `${a.quantity > 1 ? `${a.quantity} x ` : ''}${a.name}`).join(', ')}{j.booking.prepaid_fuel ? '. Prepaid fuel: no fuel charge at the return.' : ''}</Small>
          : j.booking?.extras?.length ? <Small>Extras ordered: {j.booking.extras.join(', ')}</Small> : null) : null}
      </View>) },
    // REQ-1370: as on the website, any number of photos in any order: 19 named shots one by one took a driver ten minutes
    { id: 'photos', title: 'Photos', ok: count > 0, need: 'Photos', body: (
      <View>
        <Small testID="upload-count" style={{ marginBottom: space.sm }}>{count ? `${count} photo${count === 1 ? '' : 's'} added${q.waiting.length ? ` · ${q.waiting.length} still uploading: carry on` : q.refused.length ? '' : ' · all uploaded'}` : 'All sides, inside, the dashboard and any damage.'}</Small>
        <Pressable testID="shoot-photos" accessibilityRole="button" accessibilityLabel="Take photos" disabled={adding} onPress={() => void addPhotos(true)} style={{ padding: space.lg, borderRadius: radius.lg, backgroundColor: color.black, marginBottom: space.sm }}>
          <Text style={[type.h2, { color: color.white }]}>Take photos</Text>
          <Text style={[type.small, { color: color.quiet }]}>The camera opens again after each one. Close it when you are done.</Text>
        </Pressable>
        <Button label="Pick many from the camera roll" variant="outline" onPress={() => void addPhotos(false)} disabled={adding} testID="add-photos" />
        <PhotosWaiting job={jobId} />
        {!later && j.booking && (j.report_kind === 'pickup' || j.report_kind === 'return') ? <View>
          <Button label={reusing ? 'Working' : j.report_kind === 'return' ? 'Car came back as it left: use the check-in photos' : 'Car was not driven since: use the last check-out photos'} variant="outline" disabled={reusing || !!prev} onPress={showPreview} testID="ck-reuse" />
          {prev ? <ReusePreview items={prev.items} from={prev.from} readings={prev.readings} busy={reusing} testId="ck-reuse-preview" onUse={reuse} onCancel={() => setPrev(null)} /> : null}
          {reuseMsg ? <Small testID="ck-reuse-msg" style={reuseMsg.ok ? undefined : { color: color.red }}>{reuseMsg.text}</Small> : null}
          <SkipPhotos booking={j.booking.booking_number} kind={j.report_kind} km={r.odometer_km ? String(r.odometer_km) : ''} fuel={r.fuel_pct !== undefined ? String(r.fuel_pct) : ''} testId="ck-skip-photos" reload={ctx.reload} />
        </View> : null}
      </View>) },
    { id: 'damage', title: pickup ? 'Damage' : 'Damage, compared with pickup', ok: closeupsMissing.length === 0, need: 'Damage close-up', body: (
      <Fold summary={newDamage ? `New damage: ${damages.filter((d) => d.is_new).length}` : 'No new damage. Found some? Add it here'} open={newDamage || (!pickup && (j.pickup?.damages ?? []).length > 0)} testID="damage-open">
        {!pickup ? (j.pickup?.damages ?? []).map((d) => (
          <Radios key={d.label} label={`${d.label}: ${d.location}, ${d.description}`} value={(r.car_diagram?.[d.label] as string | undefined) ?? 'unchanged'} onChange={(v) => set({ car_diagram: { ...(r.car_diagram ?? {}), [d.label]: v } })}
            options={[['unchanged', 'Unchanged'], ['worse', 'Worse: add it as new damage below']]} />)) : null}
        <Damages damages={damages} setDamages={setDamages} save={save} has={has} photo={photo} old={oldDamages} oldLabel={pickup ? 'Recorded before' : 'At pickup'} />
      </Fold>) },
    { id: 'clean', title: 'Cleanliness evidence', ok: !cleanNeed, need: cleanNeed ?? 'Cleanliness evidence', skip: pickup || !r.cleanliness || r.cleanliness === 'clean', body: (
      <View testID="clean-evidence">
        <Small style={{ marginBottom: space.sm }}>The car is not clean. Take at least 3 of these photos before any cleaning, then describe it. The fee is not charged without them (it goes to Fleet, then Finance).</Small>
        {CLEAN_SHOTS.map((c, i) => (
          <View key={c.shot} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
            <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink }]}>{has(CLEAN_SEQ0 + i) ? '✓ ' : ''}{c.label}</Text><Small>{c.tip}</Small></View>
            <Button label={has(CLEAN_SEQ0 + i) ? 'Retake' : 'Take photo'} variant="outline" onPress={() => void photo(CLEAN_SEQ0 + i, c.shot)} testID={`clean-shot-${c.shot}`} />
          </View>))}
        <Small testID="clean-count" style={{ marginBottom: space.sm }}>{cleanPhotos} of at least 3 photos taken</Small>
        <Button label={r.clean_video_ref ? 'Video kept: replace it' : 'Add a short video (optional)'} variant="outline" disabled={sending > 0} onPress={() => void cleanVideo()} testID="clean-video" />
        <Field label="Describe it: the smell, where, how strong (the renter sees this)" multiline value={r.clean_description ?? ''} onChangeText={(x) => set({ clean_description: x })} testID="clean-description"
          placeholder="Strong cigarette smell in the whole cabin; ash in both cupholders; a burn on the rear seat" />
      </View>) },
    { id: 'tracker', title: 'Tracker', ok: trackerOk, need: 'Tracker', skip: !pickup || later, body: (
      <View testID="tracker">
        <CheckRow ok={j.tracker.reporting} text={j.tracker.reporting ? 'Tracker in place and reporting' : j.tracker.installed ? 'Tracker not reporting' : 'No tracker installed'} />
        {!j.tracker.reporting ? <>
          <Small style={{ marginBottom: space.sm }}>Last reading: {j.tracker.reported_at ? linkWhen(j.tracker.reported_at) : 'none'}</Small>
          <Button label="Check again" variant="outline" onPress={ctx.reload} />
          {res ? <TrackerOverride jobId={jobId} r={res} reload={ctx.reload} /> : null}
          {!j.tracker.override ? <Button label="Stop: do not release the car" onPress={() => block('The Tracker is not reporting')} /> : null}
        </> : null}
      </View>) },
    { id: 'late', title: `Late return: late by ${late?.late_text ?? ''}`, ok: !lateProblem, need: 'Late return choice', skip: !late, body: late ? (
      late.decision && late.decision.status !== 'pending' ? <Small>{decisionText(late.decision)}</Small>
        : late.may.decide ? <><Small style={{ marginBottom: space.sm }}>The car is back after the return time. A late return is not charged by itself: choose now, or leave it to the office. The amounts are as of now; the charge follows the time you complete the return.</Small>
            <LateReturnChoice late={late} value={lateChoice} onChange={setLateChoice} later /></>
        : <Small>The office chooses the late return charge on the booking.</Small>) : null },
    { id: 'notes', title: 'Notes and belongings', ok: true, optional: true, body: (
      <Fold summary={pickup ? 'Add a note for Fleet (optional)' : 'Belongings left in the car, or a note (optional)'} open={Boolean(r.notes || r.belongings_found)} testID="notes-open">
        {!pickup ? <Field label={`Anything left in the car (bag and label it with ${j.booking?.booking_number ?? ''})`} multiline value={r.belongings_found ?? ''} onChangeText={(x) => set({ belongings_found: x })} /> : null}
        <Field label={pickup ? 'Note for Fleet (anything missing or not clean)' : 'The renter\'s note, if they dispute a finding'} multiline value={r.notes ?? ''} onChangeText={(x) => set({ notes: x })} />
      </Fold>) },
    { id: 'sign', title: 'Review and sign', ok: signOk, need: renterToSign ? 'The renter\'s signature' : 'Your signature', body: (
      <View>
        <View testID="summary" style={{ marginBottom: space.md }}>
          <Pair k="Odometer" v={r.odometer_km ? `${r.odometer_km.toLocaleString('en-CA')} km` : 'Not entered yet'} /><Pair k="Fuel or charge" v={`${r.fuel_pct ?? ''}%`} /><Pair k="Keys" v={String(r.keys_count ?? 0)} /><Pair k="Photos" v={String(count)} />
          <Pair k="Damage" v={`${oldDamages.length} recorded before${newDamage ? `; new: ${damages.filter((d) => d.is_new).map((d) => `${d.label} ${d.location}`).join(', ')}` : '; nothing new'}`} />
          {r.cleanliness ? <Pair k="Cleanliness" v={r.cleanliness.replace(/_/g, ' ')} /> : null}
        </View>
        {pickup ? (!unattended ? <Sign who="renter" label={`${j.booking?.renter?.name ?? 'Renter'} signs`} done={Boolean(r.renter_signature_ref)} sign={sign} />
            : <Hint>{later ? 'Recorded with the details later: the renter does not sign here.' : 'Unattended handover: the renter\'s own photo set stands in for their signature.'}</Hint>)
          : later ? <Hint>Recorded with the details later: the renter does not sign here.</Hint> : <>
            {r.renter_present !== false && !r.renter_declined_to_sign ? <Sign who="renter" label={`${j.booking?.renter?.name ?? 'Renter'} signs`} done={Boolean(r.renter_signature_ref)} sign={sign} /> : null}
            <Fold summary="The renter is not here, or will not sign" open={r.renter_present === false || Boolean(r.renter_declined_to_sign)} testID="sign-other">
              <Tick label="The renter is not here: I have the car and the keys" on={r.renter_present === false} set={(v) => set({ renter_present: !v })} testID="renter-absent" />
              <Tick label="The renter declined to sign" on={Boolean(r.renter_declined_to_sign)} set={(v) => set({ renter_declined_to_sign: v })} testID="renter-declined" />
              {r.renter_declined_to_sign ? <Field label="Their reason" value={r.renter_decline_reason ?? ''} onChangeText={(x) => set({ renter_decline_reason: x })} /> : null}
            </Fold></>}
        <Sign who="staff" label="You sign" done={Boolean(r.staff_signature_ref)} sign={sign} />
        {!pickup ? <Hint>Check-out is the moment you complete this return; the server stamps the time.</Hint> : null}
      </View>) }
  ];

  const shown = parts.filter((x) => !x.skip);
  const needed = stillNeeded(shown);
  const loading = sending > 0 || adding || q.waiting.length > 0;
  const can = needed.length === 0 && !loading && !q.refused.length;
  const primary = pickup ? (later ? 'Save the details' : 'Hand over the keys') : later ? 'Save the details' : 'Complete the return';
  if (done) return <Appear><View testID="field-done" style={{ alignItems: 'center', padding: space.xl, gap: space.md }}><Mark ok /><Text style={[type.h2, { textAlign: 'center' }]}>{done}</Text><Button label={backLabel} onPress={() => ctx.open(back)} testID="checklist-back" style={{ alignSelf: 'stretch' }} /></View></Appear>;
  if (stop) return <Appear><View testID="field-stop" accessibilityRole="alert" style={{ alignItems: 'center', padding: space.xl, gap: space.md }}><Mark ok={false} /><Text style={[type.h2, { textAlign: 'center' }]}>Do not release the car. Call CarmaCars.</Text><Text style={type.body}>{stop}</Text><Button label={backLabel} variant="outline" onPress={() => ctx.open(back)} style={{ alignSelf: 'stretch' }} /></View></Appear>;
  const must = shown.filter((x) => !x.optional);
  const doneCount = must.filter((x) => x.ok).length;
  return (
    <View testID="checklist">
      <View style={{ marginBottom: space.md }}>
        <Text testID="step-count" style={[type.h3]}>{doneCount} of {must.length} done <Text style={type.small}>{pickup ? 'Check in' : 'Check out'}{j.vehicle.plate ? `, ${j.vehicle.plate}` : ''}</Text></Text>
        {j.vehicle.plate ? <Small testID="plate-first">First, check the plate is <B>{j.vehicle.plate}</B>. A different car stops the job.</Small> : null}
        <View accessibilityRole="progressbar" accessibilityLabel="Checklist progress" accessibilityValue={{ min: 0, max: must.length, now: doneCount, text: `${doneCount} of ${must.length} done` }} style={{ flexDirection: 'row', gap: 4, marginVertical: space.sm }}>
          {must.map((x) => <View key={x.id} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: x.ok ? color.ok : needed[0]?.id === x.id ? color.red : color.track }} />)}
        </View>
        <Small testID="save-state" style={saved === 'phone' ? { color: color.red } : undefined}>{saved === 'phone' ? 'No signal. Answers kept on this phone.' : saved === 'saving' ? 'Saving' : saved === 'saved' ? 'Saved' : 'Answers save as you go'}{sending > 0 ? ` · ${sending} photo${sending > 1 ? 's' : ''} sending` : ''}</Small>
        {saved === 'phone' ? <Button label="Try again" variant="outline" onPress={() => send(r)} /> : null}
      </View>
      {shown.map((x) => (
        <View key={x.id} testID={`part-${x.id}`} style={{ marginBottom: space.lg, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: color.line }}>
          {!x.optional ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }} accessible accessibilityRole="header" accessibilityLabel={`${x.title}: ${x.ok ? 'done' : 'to do'}`}>
            <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: x.ok ? color.ok : color.line, backgroundColor: x.ok ? color.ok : color.white, alignItems: 'center', justifyContent: 'center' }}>{x.ok ? <Icon name="tick" size={14} tint={color.white} /> : null}</View>
            <Text style={[type.h3, { flex: 1 }]}>{x.title}</Text></View> : null}
          {x.body}
        </View>))}
      {msg ?? saveMsg ? <Appear><Notice tone="bad">{msg ?? saveMsg ?? ''}</Notice></Appear> : null}
      {timeDoubted ? <Tick label={RETURN_SURE} on={here} set={setHere} testID="return-here" /> : null}
      {tip && !(msg ?? saveMsg) ? <Notice tone="warn">{tip}</Notice> : null}
      {!can ? <Text testID="still-needed" accessibilityLiveRegion="polite" style={[type.body, { color: color.ink, fontFamily: font.semi, marginBottom: space.sm }]}>{needed.length ? `Next: ${needed[0]!.label}${needed.length > 1 ? ` and ${needed.length - 1} more` : ''}` : 'Photos still uploading'}</Text> : null}
      <Button label={pending ? 'Working' : primary} busy={pending} disabled={!can} onPress={complete} testID="complete"
        hint={!can ? (q.refused.length ? 'A photo was refused: take it again or remove it' : loading ? 'Wait for the photos to finish uploading' : `Still to do: ${needed.map((n) => n.label).join(', ')}`) : undefined} />
    </View>
  );
};

function Damages({ damages, setDamages, save, has, photo, old, oldLabel }: { damages: Damage[]; setDamages: (d: Damage[]) => void; save: (extra: Record<string, unknown>) => Promise<{ ok: boolean; message?: string }>;
  has: (seq: number) => boolean; photo: (seq: number, shot: string, label?: string) => Promise<void>; old: FieldDamage[]; oldLabel: string }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [f, setF] = useState({ location: LOCATIONS[0]!, kind: KINDS[0]!, size: '', description: '' });
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    setErr(null);
    if (f.description.trim().length < 3) { setErr('Describe the damage.'); return; }
    const d: Damage = { label: nextDamage(damages), location: f.location, kind: f.kind, size_cm: f.size ? Number(f.size) : null, description: f.description.trim(), position: pos, is_new: true };
    const r = await save({ damages: [d] });
    if (!r.ok) { setErr(r.message || 'Not saved.'); return; }
    setDamages([...damages, d]); setF({ ...f, size: '', description: '' }); setPos(null);
  };
  return (
    <View>
      {old.length > 0 ? old.map((d) => <Small key={d.label}>{oldLabel}: <B>{d.label}</B> {d.location}, {d.description}</Small>) : null}
      {damages.filter((d) => d.is_new).map((d) => (
        <View key={d.label} testID={`damage-${d.label}`} style={{ marginVertical: space.sm }}>
          <Text style={type.body}><B>{d.label}</B> {d.location}, {d.kind}{d.size_cm ? `, ${d.size_cm} cm` : ''}: {d.description}</Text>
          <Button label={has(closeupSeq(d.label)) ? 'Close-up taken: retake' : 'Take the close-up'} variant="outline" onPress={() => void photo(closeupSeq(d.label), 'damage_closeup', d.label)} testID={`closeup-${d.label}`} />
        </View>))}
      <Label>Add new damage</Label>
      <Hint>Tap the car where it is, then say what it is.</Hint>
      <CarDiagram marks={[...old.map((d) => ({ label: d.label, position: d.position, old: true })), ...damages.filter((d) => d.is_new)]} picked={pos} onPick={setPos} />
      <Select label="Where" value={f.location} options={LOCATIONS.map((x) => [x, x] as [string, string])} onChange={(v) => setF({ ...f, location: v })} testID="damage-location" />
      <Select label="Type" value={f.kind} options={KINDS.map((x) => [x, x] as [string, string])} onChange={(v) => setF({ ...f, kind: v })} />
      <Field label="Size (cm)" keyboardType="decimal-pad" value={f.size} onChangeText={(x) => setF({ ...f, size: x.replace(/[^\d.]/g, '') })} />
      <Field label="What it is" value={f.description} onChangeText={(x) => setF({ ...f, description: x })} testID="damage-description" error={err} />
      <Button label="Add the damage" variant="outline" onPress={() => void add()} testID="damage-add" />
    </View>
  );
}

function TrackerOverride({ jobId, r, reload }: { jobId: string; r: NonNullable<FieldJob['resolve']>; reload: () => void }) {
  const { fn } = useCall();
  const [reason, setReason] = useState('');
  const [m, setM] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useRun();
  if (r.tracker_override) return <Text testID="tracker-overridden" style={[type.body, { color: color.ok }]}>✓ Released without the tracker: {r.tracker_override.reason}. An Admin was told.</Text>;
  if (!r.tracker_override_allowed) return null;
  return (
    <View testID="fix-tracker"><Fold summary="The car has to go anyway?">
      <Small style={{ marginBottom: space.sm }}>Say why. The car is released with the tracker recorded as not reporting, and an Admin gets an urgent task right away.</Small>
      <Field label="Reason" multiline value={reason} onChangeText={setReason} testID="fix-tracker-reason" placeholder="Underground parking, no signal; the office confirmed by phone" />
      <Button label={pending ? 'Saving' : 'Release without the tracker'} busy={pending} disabled={reason.trim().length < 10} hint={reason.trim().length < 10 ? 'Write the reason first (10 characters or more)' : undefined} testID="fix-tracker-save"
        onPress={() => run(async () => { const x = await fn('booking.fieldAct', { action: 'tracker_override', p: { job: jobId, reason: reason.trim() } }); setM(x.ok ? { ok: true, text: 'Recorded. An Admin was told. Go on.' } : { ok: false, text: x.message }); if (x.ok) reload(); })} />
      {m ? <Notice tone={m.ok ? 'ok' : 'bad'}>{m.text}</Notice> : null}
    </Fold></View>
  );
}
