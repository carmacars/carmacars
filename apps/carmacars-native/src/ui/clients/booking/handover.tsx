import { isValidElement, useEffect, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { ANGLES, FUEL_EIGHTHS, emptyReading, readingPayload, readingPhotos, readingProblem, readingValues, selfieLive, type ReadingState } from '@/shared';
import { useApp } from '@/app-state';
import { locate } from '@/native';
import { color, radius, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Check, Chip, Field, Notice, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { B, Fold, Head, Hint, Label, Radios, Said, Select, Small, instantOf, localParts, pickPhoto, useCall, useRun, wire, type Msg } from './parts';
import { pickPhotos } from '../common/pick';
import { randomUUID } from 'expo-crypto';
import { MISSING, SAVING, type FormCall } from '@/logic/photo-finish';
import { finishWhenSent, forgetGroup, NOT_KEPT, picking, queueFor, saveOf, unqueue, useGroup, useSaved } from '@/photo-queue';
import { Sending } from '@/ui/sending';
import { EsignFlow } from '../people/EsignFlow';
import type { Term } from '../../../../../../web/src/features/signing/terms.ts';
import { useWhenSaved } from '@/ui/when-saved';
import type { EsignMissing, EsignReady } from '../../../../../../web/src/features/signing/types.ts';
import { DashAnswer, readDash } from '@/ui/dash-read';
import type { DashReadAnswer } from '@/logic/renter/shared';
import { StaffIdentity } from './ready-resolve';
import { LATE_KEYS, LATE_LABEL, NO_CHOICE, RETURN_SURE, SKIP_REASON, choiceAmount, choiceNeedsAdmin, choicePayload, choiceProblem, decisionText, isOdometerDoubt, isReturnDoubt, optionDetail, reuseFuel, reuseNote, skipPayload, skipProblem, type LateChoice, type LateReturn } from './rules';

// The native counterparts of the booking's handover parts: HandoverOneScreen (web: features/handover/HandoverOneScreen.tsx
// with its PhotoPicker, DashReading, ReusePreview and SkipPhotos), LateReturnDecide (LateReturnChoice.tsx) and SignNow
// (SignNow.tsx, the in-person signing on this phone).

const fmt = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
type Raw = { ok?: boolean; message?: string };

// ---------------------------------------------------------------- the late return choice (shared with the Checklist)
export function LateReturnChoice({ late, value, onChange, later = false }: { late: LateReturn; value: LateChoice; onChange: (c: LateChoice) => void; later?: boolean }) {
  const amount = choiceAmount(value, late);
  const problem = choiceProblem(value, late);
  return (
    <View testID="late-choice">
      <Radios label="How is the late return charged?" value={value.option} onChange={(o) => onChange(o === '' ? NO_CHOICE : { ...value, option: o })}
        options={[...(later ? [['', 'Decide later', 'The office chooses on the booking. Nothing is charged until then.'] as ['', string, string]] : []),
          ...LATE_KEYS.map((k) => [k, LATE_LABEL[k], optionDetail(k, late)] as [LateChoice['option'], string, string])]} />
      {value.option === 'extra_days' ? <Field label="Extra days" keyboardType="number-pad" value={value.days} placeholder={String(late.options.find((o) => o.key === 'extra_days')?.days ?? 1)}
        onChangeText={(x) => onChange({ ...value, days: x.replace(/\D/g, '') })} testID="late-days" /> : null}
      {value.option === 'custom' ? <Field label="Amount before tax ($)" keyboardType="decimal-pad" value={value.amount} onChangeText={(x) => onChange({ ...value, amount: x.replace(/[^\d.]/g, '') })} testID="late-amount" /> : null}
      {value.option === 'custom' || value.option === 'waive' ? <Field label={value.option === 'waive' ? 'Why it is waived' : 'What it is for (the renter sees it)'} maxLength={300} value={value.reason} onChangeText={(x) => onChange({ ...value, reason: x })} testID="late-reason" /> : null}
      {value.option !== '' ? <Small testID="late-summary" style={{ marginBottom: space.sm }}>
        {problem ?? (value.option === 'waive' ? 'No charge for the late return.' : `${fmt(amount ?? 0)} plus tax goes on the return statement. It is taken from the deposit, or from the card on file if the deposit does not cover it.`)}
        {!problem && choiceNeedsAdmin(value, late) ? ' This one waits for an Admin before it counts.' : ''}{!problem ? ' The renter gets a message that says so.' : ''}</Small> : null}
    </View>
  );
}

export const LateReturnDecide: ClientComp<{ late: LateReturn }> = ({ p, ctx }) => {
  const { act } = useCall();
  const late = p.late;
  const [c, setC] = useState<LateChoice>(NO_CHOICE);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const d = late.decision;
  const send = (x: Record<string, unknown>) => run(async () => {
    setMsg(null);
    const r = await act<{ status: string; renter_told?: boolean }>('ops', 'late_return_decide', { booking: late.booking_id, ...x });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.status === 'needs_admin' ? 'Saved. It waits for an Admin: they have a To do.' : `Saved.${r.data.renter_told ? ' The renter has a message about it.' : ''}` });
    setC(NO_CHOICE); ctx.reload();
  });
  const go = () => { const x = choicePayload(c, late); if (!x) { setMsg({ ok: false, text: choiceProblem(c, late) ?? 'Choose how the late return is charged.' }); return; } send(x); };
  const open = !late.locked && late.may.decide && (!d || d.status === 'pending' || late.may.admin);
  const form = <><LateReturnChoice late={late} value={c} onChange={setC} />
    <Button label={pending ? 'Working' : 'Save the late return charge'} busy={pending} disabled={!c.option} hint={!c.option ? 'Choose how the late return is charged first' : undefined} onPress={go} testID="late-save" /></>;
  return (
    <View testID="late-return">
      <Text testID="late-return-facts" style={[type.body, { color: color.red, marginBottom: space.sm }]}><B>Late by {late.late_text}.</B> {d ? decisionText(d) : 'No late return charge is chosen yet. Nothing is charged until someone chooses.'}</Text>
      {late.locked ? <Hint>The late return charge is on a statement or paid: credit or refund it from Money instead.</Hint> : null}
      {d?.status === 'needs_admin' && late.may.admin && !late.locked ? <Button label={pending ? 'Working' : 'Approve as asked'} busy={pending} onPress={() => send({ approve: true })} testID="late-approve" /> : null}
      {open ? (d && d.status !== 'pending' ? <Fold summary={d.status === 'needs_admin' ? 'Choose another way instead' : 'Admin: change the late return charge'} testID="late-change">{form}</Fold> : form) : null}
      <Said m={msg} />
    </View>
  );
};

// ---------------------------------------------------------------- SkipPhotos (shared with the Checklist)
export function SkipPhotos({ booking, kind, at, km: km0 = '', fuel: fuel0 = '', extra, testId = 'skip-photos', reload }: { booking: string; kind: 'pickup' | 'return'; at?: string; km?: string; fuel?: string; extra?: Record<string, unknown>; testId?: string; reload: () => void }) {
  const { act } = useCall();
  const [typed, setTyped] = useState(SKIP_REASON);
  const [km, setKm] = useState(km0);
  const [fuel, setFuel] = useState(fuel0);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  // REQ-1300: the reading was refused as too far for the days: a tick keeps it
  const [doubted, setDoubted] = useState(false);
  const [sure, setSure] = useState(false);
  const [timeDoubted, setTimeDoubted] = useState(false);
  const [here, setHere] = useState(false);
  useEffect(() => { setHere(false); }, [at]); // another time is asked about again
  const send = () => run(async () => {
    const problem = skipProblem(typed, km, fuel);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const r = await act('ops', 'handover_record_now', skipPayload({ booking, kind, at, typed, km, fuel, extra: { ...extra, ...(sure ? { odometer_confirmed: true } : {}), ...(here ? { return_confirmed: true } : {}) } }));
    if (!r.ok && isOdometerDoubt(r.message)) setDoubted(true);
    if (!r.ok && isReturnDoubt(r.message)) setTimeDoubted(true);
    setMsg(r.ok ? { ok: true, text: `${kind === 'pickup' ? 'Checked in' : 'Checked out'} without photos. Fleet has a task to add the photos and readings.` } : { ok: false, text: r.message });
    if (r.ok) reload();
  });
  return (
    <View testID={testId}><Fold summary="No photos now: skip them and record this">
      <Field label="Why the photos are skipped" value={typed} onChangeText={setTyped} maxLength={300} testID={`${testId}-why`} />
      <Field label="Odometer (km), if known" keyboardType="number-pad" value={km} onChangeText={setKm} />
      <Field label="Fuel or charge (%), if known" keyboardType="number-pad" value={fuel} onChangeText={setFuel} />
      <Hint>The time is the one above. The skip and the reason go on the report, and Fleet gets a task to add the photos later.</Hint>
      <Said m={msg} />
      {doubted ? <Check label="I checked the dash: the odometer is right" on={sure} onChange={setSure} testID={`${testId}-sure`} /> : null}
      {timeDoubted ? <Check label={RETURN_SURE} on={here} onChange={setHere} testID={`${testId}-here`} /> : null}
      <Button label={pending ? 'Saving' : 'Record without photos'} variant="outline" busy={pending} disabled={msg?.ok === true} onPress={send} testID={`${testId}-go`} />
    </Fold></View>
  );
}

// ---------------------------------------------------------------- the photos to reuse (shared with the Checklist)
export type PreviewItem = { i: number; ok: boolean; label: string; url?: string | null };
export function ReusePreview({ items, from, readings, note, busy, onUse, onCancel, testId }: { items: PreviewItem[]; from: string; readings: string; note?: string; busy: boolean; onUse: () => void; onCancel: () => void; testId: string }) {
  const usable = items.filter((x) => x.ok).length;
  const site = useApp().config?.site_url ?? 'https://carmacars.ca';
  return (
    <Appear><View testID={testId} accessibilityLabel="Photos to reuse" style={{ marginBottom: space.md }}>
      <Small><B>{usable} of {items.length} photos can be reused</B> from {from}. {readings}</Small>
      <Wrap style={{ marginVertical: space.sm }}>{items.map((x) => (x.ok && x.url ? <View key={x.i} testID={`${testId}-item`} style={{ width: 96, gap: 2 }}>
        <Image source={{ uri: new URL(x.url, site).toString() }} accessibilityLabel={x.label} contentFit="cover" style={{ width: 96, height: 72, borderRadius: radius.md, backgroundColor: color.field }} />
        <Small>{x.label}</Small></View> : <Badge key={x.i} label={x.ok ? x.label : `${x.label}: file not found`} tone={x.ok ? 'muted' : 'red'} />))}</Wrap>
      {note ? <Hint>{note}</Hint> : null}
      <Button label={busy ? 'Copying the photos' : 'Use these photos'} busy={busy} disabled={!usable} hint={!busy && !usable ? 'None of the photos can be found' : undefined} onPress={onUse} testID={`${testId}-use`} />
      <Button label="Do not use" variant="outline" disabled={busy} onPress={onCancel} testID={`${testId}-cancel`} />
    </View></Appear>
  );
}

// ---------------------------------------------------------------- HandoverOneScreen
type Picked = { bucket: string; path: string; angle: string | null; uri?: string };
/** What staff found inside the car at a check-out (web ConditionFound.tsx, 6415): it drafts the cleaning fee. */
const FOUND = [['dirt', 'Dirt or mess'], ['scent', 'A smell'], ['smoke', 'Smoke'], ['pet', 'Pet hair']] as const;
type Found = Record<(typeof FOUND)[number][0], boolean> & { note: string };
const noneFound = (): Found => ({ dirt: false, scent: false, smoke: false, pet: false, note: '' });
const anyFound = (f: Found) => FOUND.some(([k]) => f[k]);
function ConditionFound({ value, onChange, testID }: { value: Found; onChange: (f: Found) => void; testID: string }) {
  return (
    <View testID={testID} style={{ marginBottom: space.md }}>
      <Label>What did you find inside the car?</Label>
      <Wrap style={{ marginBottom: space.sm }}>{FOUND.map(([k, l]) => <Chip key={k} label={l} on={value[k]} onPress={() => onChange({ ...value, [k]: !value[k] })} testID={`${testID}-${k}`} />)}</Wrap>
      {anyFound(value) ? <Field label="Describe it (where, how strong)" multiline maxLength={300} value={value.note} onChangeText={(note) => onChange({ ...value, note })} testID={`${testID}-note`} help="Fleet and Finance review the cleaning fee. Take photos of it above first: the fee is not charged without them." />
        : <Hint>Leave all off when the car is clean.</Hint>}
    </View>
  );
}
const nowLocal = () => localParts(new Date().toISOString());
export const HandoverOneScreen: ClientComp<{ booking: string; number: string; kind: 'pickup' | 'return'; who: 'staff' | 'renter'; isAdmin?: boolean;
  /** REQ-953: the Camera tab's photos, already sent, and what to do once they are on the report */ initialPhotos?: Picked[]; onSaved?: () => void }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const { booking, kind, who, isAdmin = false } = p;
  const pickup = kind === 'pickup';
  const [[d0, t0]] = useState(nowLocal);
  const [day, setDay] = useState(d0); const [time, setTime] = useState(t0);
  const at = instantOf(day, time) ?? '';
  const [reading, setReading] = useState<ReadingState>(emptyReading());
  const [dashUri, setDashUri] = useState<string | null>(null);
  const [selfieUri, setSelfieUri] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [found, setFound] = useState(noneFound);
  const [readBusy, setReadBusy] = useState(false);
  const [photos, setPhotos] = useState<Picked[]>(p.initialPhotos ?? []);
  // REQ-953 (7591): photos put on this booking from the Unsorted tray are here already
  useEffect(() => { if (who === 'staff') void fn<Picked[]>('sfield.trayWaiting', { booking, kind }).then((r) => { if (r.ok && r.data?.length) setPhotos((cur) => [...cur, ...r.data.filter((x) => !cur.some((y) => y.path === x.path))]); }); }, [who, booking, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  // REQ-1370: every photo is kept on the phone at once and sent in the background (src/photo-queue.ts); the save waits for them
  const group = `handover:${booking}:${kind}`;
  const q = useGroup(group);
  const [saveKey, setSaveKey] = useState(randomUUID);
  const [dep, setDep] = useState(''); const [owed, setOwed] = useState(''); const [sig, setSig] = useState('');
  const [people, setPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [onBehalf, setOnBehalf] = useState('');
  useEffect(() => { if (who === 'staff') void fn<Array<{ id: string; name: string }>>('booking.handoverFieldPeople').then((r) => { if (r.ok) setPeople(r.data ?? []); }); }, [who]); // eslint-disable-line react-hooks/exhaustive-deps
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const [reusedFrom, setReusedFrom] = useState('');
  const [reusing, runReuse] = useRun();
  const [prev, setPrev] = useState<{ items: PreviewItem[]; from: string; readings: string } | null>(null);
  const dayOf = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(iso));

  // one photo to private storage (the web's /api/handover-photo), as the signed-in person
  const send = async (file: { name: string; type: string; uri: string }): Promise<{ bucket: string; path: string; uri: string; takenAt: string } | null> => {
    // the save that waits was given the photos of that moment: a later one would miss the report
    if (saveOf(group) && !saveOf(group)!.error) { setMsg({ ok: false, text: SAVING }); return null; }
    const path = await queueFor(group, 'photo', file, { via: 'portal', action: 'booking.handoverPhoto', p: JSON.stringify({ scope: who === 'renter' ? 'self-pickup' : 'one-screen', id: booking }) });
    if (!path) { setMsg({ ok: false, text: NOT_KEPT }); return null; }
    return { bucket: 'condition-photos', path, uri: file.uri, takenAt: new Date().toISOString() };
  };
  const upload = async (o: { camera: boolean; front?: boolean }) => {
    const r = await pickPhoto(o);
    if (!r.ok) { if (r.message) setMsg({ ok: false, text: r.message }); return null; }
    const sent = await picking(group, () => send(r.file));
    return sent ? { ...sent, file: r.file } : null;
  };
  const joined = (x: Awaited<ReturnType<typeof send>>) => { if (x) setPhotos((cur) => [...cur, { bucket: x.bucket, path: x.path, angle: null, uri: x.uri }]); };
  const again = (old: { path: string } | null | undefined) => { if (old) unqueue(old.path); };
  const addPhoto = async (camera: boolean) => {
    if (camera) { joined(await upload({ camera })); return; }
    const r = await pickPhotos({ many: true });
    if (!r.ok) { if (r.text) setMsg({ ok: false, text: r.text }); return; }
    await picking(group, async () => { for (const file of r.files) { const x = await send(file); if (!x) return; joined(x); } });
  };
  const dash = async () => { const x = await upload({ camera: true }); if (!x) return; again(reading.dash); setDashUri(x.uri);
    setReadBusy(true); await readDash(setReading, { bucket: x.bucket, path: x.path }, () => fn<DashReadAnswer>('fleet.catchup_dash', { booking, file: wire(x.file) })); setReadBusy(false); };
  const selfie = async () => {
    const [x, fix] = await Promise.all([upload({ camera: !onBehalf, front: true }), locate()]);
    if (x) { again(reading.selfie); setSelfieUri(x.uri); setReading((s) => ({ ...s, selfie: { bucket: x.bucket, path: x.path, taken_at: x.takenAt, live: !onBehalf && selfieLive(Date.parse(x.takenAt)), latitude: fix?.lat ?? null, longitude: fix?.lng ?? null } })); }
  };
  const showPreview = () => runReuse(async () => {
    setMsg(null);
    const r = (await fn('booking.handoverReuse', { booking, kind, preview: true })) as Raw & { booking_number?: string | null; completed_at?: string; odometer_km?: number | null; fuel_pct?: number | null; items?: Array<{ i: number; angle: string | null; ok: boolean; url?: string | null }> };
    if (!r.ok || !r.items) { setMsg({ ok: false, text: r.message ?? 'Nothing to reuse.' }); return; }
    const d = r.completed_at ? dayOf(r.completed_at) : '';
    setPrev({ items: r.items.map((x) => ({ i: x.i, ok: x.ok, url: x.url, label: x.angle ? x.angle.replace(/_/g, ' ') : `Photo ${x.i + 1}` })),
      from: kind === 'return' ? `this booking's check-in${d ? ` of ${d}` : ''}` : `the last check-out${r.booking_number ? ` (${r.booking_number})` : ''}${d ? ` of ${d}` : ''}`,
      readings: `Odometer ${typeof r.odometer_km === 'number' ? `${r.odometer_km.toLocaleString('en-CA')} km` : 'not recorded'}, fuel ${typeof r.fuel_pct === 'number' ? `${r.fuel_pct}%` : 'not recorded'}.` });
  });
  const reuse = () => runReuse(async () => {
    setMsg(null);
    const r = (await fn('booking.handoverReuse', { booking, kind })) as Raw & { booking_number?: string | null; completed_at?: string; odometer_km?: number | null; fuel_pct?: number | null; photos?: Array<{ bucket: string; path: string; angle: string | null; name: string }>; missing?: number };
    if (!r.ok || !r.photos) { setMsg({ ok: false, text: r.message ?? 'Nothing to reuse.' }); return; }
    const dsh = r.photos.find((x) => x.angle === 'dashboard');
    setPhotos((cur) => [...cur, ...r.photos!.filter((x) => x !== dsh).map((x) => ({ bucket: x.bucket, path: x.path, angle: x.angle }))]);
    setReading((cur) => ({ ...cur, dash: dsh ? { bucket: dsh.bucket, path: dsh.path } : cur.dash, ai: null, confirmed: false, reused: true, km: typeof r.odometer_km === 'number' ? String(r.odometer_km) : cur.km, fuel: reuseFuel(r.fuel_pct) || cur.fuel }));
    setPrev(null);
    setReusedFrom(reuseNote(kind, r, dayOf));
    setMsg({ ok: true, text: `${r.photos.length} photos added${r.missing ? ` (${r.missing} could not be found)` : ''}. Check the odometer and fuel, then save.${dsh ? '' : ' Add a dashboard photo: the earlier report had none.'}` });
  });
  const [doubted, setDoubted] = useState(false);
  const [sure, setSure] = useState(false);
  const [timeDoubted, setTimeDoubted] = useState(false);
  const [here, setHere] = useState(false);
  useEffect(() => { setHere(false); }, [at]); // another time is asked about again
  const go = () => run(async () => {
    setMsg(null);
    const problem = readingProblem(reading);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const ph = [...photos.map(({ bucket, path, angle }) => ({ bucket, path, angle })), ...readingPhotos(reading)];
    const { odometer_km: km, fuel_pct: fuel } = readingValues(reading);
    const body = { booking, kind, at, odometer_km: km, fuel_pct: fuel, note, photos: ph, reading: readingPayload(reading), deposit_waiver_reason: dep, deposit_pending_reason: owed, signature_override_reason: sig, on_behalf_of: onBehalf || undefined, odometer_confirmed: sure || undefined, return_confirmed: here || undefined, condition: kind === 'return' && anyFound(found) ? found : undefined, reused: !!reusedFrom, save_key: saveKey };
    if (q.onWay) { finishWhenSent(group, 'form', { call: 'fn', action: 'booking.oneScreenHandover', p: body } satisfies FormCall, `${pickup ? 'Check-in' : 'Check-out'} ${p.number}`); return; }
    const now = q.ready(body);
    if (!now) { setMsg({ ok: false, text: MISSING }); return; }
    const r = await fn('booking.oneScreenHandover', now);
    setMsg(r.ok ? { ok: true, text: (onBehalf ? `Entered for ${people.find((x) => x.id === onBehalf)?.name ?? 'the field person'}, who gets the credit. ` : '') + (pickup ? 'Checked in: the rental has started.' : 'Checked out: the trip is completed; any extra km and fuel are charged from the rate sheet and shown on the return receipt.') } : { ok: false, text: r.message });
    if (!r.ok && isOdometerDoubt(r.message)) setDoubted(true);
    if (!r.ok && isReturnDoubt(r.message)) setTimeDoubted(true);
    if (r.ok) { forgetGroup(group); saved(); }
  });
  const saved = () => { p.onSaved?.(); setPhotos([]); setReading(emptyReading()); setReusedFrom(''); setFound(noneFound()); setDoubted(false); setSure(false); setDashUri(null); setSelfieUri(null); setTimeDoubted(false); setHere(false); setSaveKey(randomUUID()); ctx.reload(); };
  useSaved(group, () => { setMsg({ ok: true, text: pickup ? 'Checked in.' : 'Checked out.' }); saved(); });
  // refused while it waited: the same ticks as when it is refused at once
  const why = q.save?.error ?? '';
  const angles = ANGLES.filter(([k]) => !['odometer', 'fuel'].includes(k));
  return (
    <View testID={`one-screen-${kind}`}>
      {who === 'staff' && people.length > 0 ? <>
        <Select label="Entering this for a field person (optional)" value={onBehalf} onChange={setOnBehalf} testID={`os-${kind}-behalf`} options={[['', 'No: I did it myself'], ...people.map((x) => [x.id, x.name] as [string, string])]} />
        <Hint>Upload the photos and the selfie they sent you (for example on WhatsApp). They get the credit; the report shows you entered it.</Hint>
      </> : null}
      {who === 'staff' ? <>
        <Button label={reusing ? 'Working' : pickup ? 'Car not driven since the last check-out: use those photos' : 'Car came back as it left: use the check-in photos'} variant="outline"
          disabled={reusing || pending || !!reusedFrom || !!prev} onPress={showPreview} testID={`os-${kind}-reuse`} hint={reusedFrom ? 'Already added below' : undefined} />
        {prev ? <ReusePreview items={prev.items} from={prev.from} readings={prev.readings} busy={reusing} testId={`os-${kind}-preview`} onUse={reuse} onCancel={() => setPrev(null)} note="The photos are copied under this booking. You can still add or remove photos before saving." /> : null}
        {reusedFrom ? <Small testID={`os-${kind}-reused`}>{reusedFrom}</Small> : null}
      </> : null}

      <Label>{who === 'renter' ? 'Photos of the car as you get it (all sides, inside, any damage)' : 'Photos (add to the renter\'s, if they took some)'}</Label>
      <Hint>Suggested: {angles.map(([, l]) => l).join(', ')}.</Hint>
      <Wrap style={{ marginBottom: space.sm }} >
        {photos.map((x, i) => (
          <View key={`${x.path}-${i}`} style={{ width: 96 }}>
            {x.uri ? <Image source={{ uri: x.uri }} style={{ width: 96, height: 72, borderRadius: radius.sm }} contentFit="cover" accessibilityLabel={`Photo ${i + 1}`} /> : <View style={{ width: 96, height: 72, borderRadius: radius.sm, backgroundColor: color.field, alignItems: 'center', justifyContent: 'center' }}><Small>{x.angle?.replace(/_/g, ' ') ?? `Photo ${i + 1}`}</Small></View>}
            <Select label="Angle" value={x.angle ?? ''} options={[['', 'None'], ...angles.map(([k, l]) => [k, l] as [string, string])]} onChange={(a) => setPhotos((cur) => cur.map((y, j) => (j === i ? { ...y, angle: a || null } : y)))} />
            <Button label="Remove" variant="outline" onPress={() => { unqueue(x.path); setPhotos((cur) => cur.filter((_, j) => j !== i)); }} />
          </View>))}
      </Wrap>
      <View style={{ flexDirection: 'row', gap: space.sm }} testID={`os-${kind}-photos`}>
        <Button label="Take a photo" variant="outline" onPress={() => void addPhoto(true)} style={{ flex: 1 }} />
        <Button label="From photos" variant="outline" onPress={() => void addPhoto(false)} style={{ flex: 1 }} />
      </View>

      {pickup && who === 'staff' ? <StaffIdentity booking={booking} call="ops_read" ctx={ctx} /> : null}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <WhenField label={pickup ? 'Picked up at' : 'Returned at'} mode="date" value={day} onChange={setDay} />
        <WhenField label="Time" mode="time" value={time} onChange={setTime} />
      </View>

      <Card testID={`os-${kind}-reading`}>
        <Head title="Odometer and fuel gauge" aside={<Badge label={reading.dash ? 'Taken' : 'Needed'} tone={reading.dash ? 'ok' : 'red'} />} />
        {dashUri ? <Image source={{ uri: dashUri }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.sm, marginBottom: space.sm }} contentFit="cover" accessibilityLabel="The photo of the dashboard" /> : null}
        <Button label={reading.dash ? 'Take it again' : 'Photograph the dashboard'} variant={reading.dash ? 'outline' : 'primary'} onPress={() => void dash()} />
        {readBusy ? <Hint>Reading the dashboard</Hint> : <DashAnswer reading={reading} onChange={setReading} testID={`os-${kind}-reading`}>
          <Field label="Odometer (km)" value={reading.km} keyboardType="number-pad" onChangeText={(x) => setReading((s) => ({ ...s, km: x.replace(/[^\d,\s]/g, '') }))} testID={`os-${kind}-reading-km`} />
          <Label>Fuel</Label>
          <Wrap>{FUEL_EIGHTHS.map(([l, pc]) => <Chip key={pc} label={l} on={reading.fuel === String(pc)} onPress={() => setReading((s) => ({ ...s, fuel: String(pc) }))} />)}</Wrap>
        </DashAnswer>}
        <View style={{ height: space.md }} />
        <Head title="A selfie in front of the car" aside={<Badge label={reading.selfie ? 'Taken' : 'Needed'} tone={reading.selfie ? 'ok' : 'red'} />} />
        {selfieUri ? <Image source={{ uri: selfieUri }} style={{ width: 120, aspectRatio: 3 / 4, borderRadius: radius.sm, marginBottom: space.sm }} contentFit="cover" accessibilityLabel="The selfie" /> : null}
        <Button label={reading.selfie ? 'Take it again' : onBehalf ? 'Add the selfie they sent' : 'Take the selfie'} variant={reading.selfie ? 'outline' : 'primary'} onPress={() => void selfie()} />
      </Card>

      {who === 'staff' && !pickup ? <ConditionFound value={found} onChange={setFound} testID={`os-${kind}-found`} /> : null}
      <Field label="Note (optional)" multiline maxLength={1000} value={note} onChangeText={setNote} />
      {who === 'staff' && pickup ? <Fold summary="Deposit not taken yet: let the car go owing it" testID="os-owed-toggle">
        <Field label="Why the car goes before the deposit is taken" value={owed} onChangeText={setOwed} testID="os-owed" help="The renter is asked for it each morning. After 48 hours an Admin gets a To do." />
      </Fold> : null}
      {who === 'staff' && pickup && isAdmin ? <Fold summary="Admin: without the deposit or the renter's signature">
        <Field label="Deposit not taken: the reason it is waived" value={dep} onChangeText={setDep} />
        <Field label="Without the renter's signature on the report: the reason" value={sig} onChangeText={setSig} />
      </Fold> : null}
      {doubted || isOdometerDoubt(why) ? <Check label="I checked the dash: the odometer is right" on={sure} onChange={setSure} testID={`os-${kind}-sure`} /> : null}
      {timeDoubted || isReturnDoubt(why) ? <Check label={RETURN_SURE} on={here} onChange={setHere} testID={`os-${kind}-here`} /> : null}
      <Sending group={group} />
      <Said m={msg} />
      <Button label={pending ? 'Saving' : who === 'renter' ? 'Check in' : pickup ? 'Check in on one screen' : 'Check out on one screen'} busy={pending} disabled={readBusy || q.adding || (!!q.save && !q.save.error)} onPress={go} testID={`os-${kind}-go`} />
      {who === 'staff' ? <SkipPhotos booking={booking} kind={kind} at={at || undefined} testId={`os-${kind}-skip`} reload={ctx.reload}
        extra={{ deposit_pending_reason: owed || null, ...(isAdmin ? { deposit_waiver_reason: dep || null, signature_override_reason: sig || null } : {}) }} /> : null}
    </View>
  );
};

// ---------------------------------------------------------------- SignNow
interface Licence { licence_front?: string | null; licence_back?: string | null; selfie?: string | null; expiry: string | null; missing: string[]; complete: boolean; verified?: boolean }
interface Signer { id: string; role: 'renter' | 'additional_driver'; name: string; signed_at: string | null; driver_id: string | null; in_person: boolean | null; licence: Licence; outside_ontario?: string | null }
interface SigningState {
  booking_id: string; booking_number: string; status: string;
  agreement: { id: string; status: string; document_id: string; document_sha256: string } | null;
  companion: { status: string; document_sha256: string } | null; partners?: Array<{ id: string; title: string; status: string }>; signers: Signer[];
}
interface Consent { n: number; code: string; title: string; text: string }
const LIC_KINDS: Array<[string, string]> = [['licence_front', 'Licence, front'], ['licence_back', 'Licence, back'], ['selfie', 'Selfie with the licence']];
const first = (n: string) => n.split(' ')[0];

export const SignNow: ClientComp<{ s: SigningState; base: string; agreement?: ReactNode; consents: Consent[]; terms: Term[]; staffName: string; pickupPrinted?: boolean; /** for the staff member only: gone once the device is handed over */ notice?: ReactNode }> = ({ p, kids, ctx }) => {
  const s = p.s;
  const [who, setWho] = useState<Signer | null>(null);
  const [mode, setMode] = useState<'staff' | 'signer' | 'done'>('staff');
  const [checks, setChecks] = useState<Record<string, { name: boolean; licence: boolean }>>({});
  const [doneMsg, setDoneMsg] = useState('');
  const open = s.agreement && (s.agreement.status === 'open' || s.agreement.status === 'signed');
  const waiting = s.signers.filter((x) => !x.signed_at);
  if (!open) return <PrepareNow s={s} reload={ctx.reload} />;
  const agreement = isValidElement(p.agreement) ? p.agreement : kids;
  if (mode === 'signer' && who) return (
    <SignerView s={s} who={who} agreement={agreement} consents={who.role === 'renter' ? p.consents : p.consents.filter((c) => c.n <= 3)} terms={p.terms}
      identity={{ name_confirmed: !!checks[who.id]?.name, licence_seen: !!checks[who.id]?.licence }} onCancel={() => setMode('staff')}
      onSigned={(declined) => { setDoneMsg(declined ? `Signed. The card was not charged: ${declined}` : 'Signed.'); setMode('done'); }} />
  );
  if (mode === 'done' && who) return (
    <Appear><Card testID="sign-now-done">
      <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{doneMsg} Thank you, {first(who.name)}.</Text>
      <Text style={[type.lead, { marginBottom: space.md }]}>Please hand the device back to {p.staffName}.</Text>
      <Button label="Back to the staff view" onPress={() => { setWho(null); setMode('staff'); ctx.reload(); }} testID="sign-now-back" />
    </Card></Appear>
  );
  return (
    <View testID="sign-now-staff">
      {p.notice}
      {waiting.length > 0 ? <Small testID="sign-now-pickup" style={{ marginBottom: space.md }}>{p.pickupPrinted ? 'The agreement shows the check-in readings (time, kilometres and fuel out): signing now makes them part of the signed copy.' : 'Signing at pickup? Record the odometer and fuel on the check-in first: the agreement then shows them and the signed copy holds them.'}</Small> : null}
      {waiting.length === 0 ? <View testID="sign-now-all-signed"><Notice tone="ok" title="Everyone has signed" /><Button label="Back to the booking" variant="outline" onPress={() => ctx.open(p.base)} /></View> : null}
      {s.signers.map((g) => (
        <Card key={g.id} testID={`sign-now-signer-${g.role}`} style={!g.signed_at ? { borderColor: color.red, borderWidth: 1.5 } : undefined}>
          <Head title={g.name} aside={<Badge label={g.role === 'renter' ? 'Renter' : 'Additional driver'} tone="muted" />} />
          {g.signed_at ? <Text style={[type.body, { color: color.ok }]}>✓ Signed{g.in_person ? ' in person' : ''}</Text> : <>
            <LicenceRow s={s} g={g} reload={ctx.reload} />
            <Label>Before you hand over the device</Label>
            <Check label={`The person in front of me is ${g.name}: the name matches their licence.`} on={!!checks[g.id]?.name} onChange={(v) => setChecks((c) => ({ ...c, [g.id]: { name: v, licence: !!c[g.id]?.licence } }))} testID="sn-name" />
            <Check label="I saw the original licence: the photo matches the person and it has not expired." on={!!checks[g.id]?.licence} onChange={(v) => setChecks((c) => ({ ...c, [g.id]: { name: !!c[g.id]?.name, licence: v } }))} testID="sn-licence" />
            <Button label={`Hand the device to ${first(g.name)}`} disabled={!checks[g.id]?.name || !checks[g.id]?.licence} hint={!checks[g.id]?.name || !checks[g.id]?.licence ? 'Check the name and the licence first' : undefined}
              onPress={() => { setWho(g); setMode('signer'); }} testID={`sn-hand-${g.role}`} />
          </>}
        </Card>))}
    </View>
  );
};

function LicenceRow({ s, g, reload }: { s: SigningState; g: Signer; reload: () => void }) {
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [err, setErr] = useState<string | null>(null);
  const l = g.licence;
  const up = (kind: string, camera: boolean) => run(async () => {
    if (!g.driver_id) return;
    const r0 = await pickPhoto({ camera, front: kind === 'selfie', name: `${kind}.jpg` });
    if (!r0.ok) { if (r0.message) setErr(r0.message); return; }
    const r = await fn<{ check: string | null }>('booking.staffLicenceUpload', { booking: s.booking_id, driver: g.driver_id, kind, file: wire(r0.file) });
    setErr(r.ok ? null : r.message); if (!r.ok) return;
    reload();
    // REQ-886: the licence read runs after the upload, never waited on
    if (r.data?.check) void fn<{ retake: string | null }>('booking.staffLicenceCheck', { check: r.data.check }).then((c) => { if (c.ok && c.data?.retake) setErr(c.data.retake); }).catch(() => undefined);
  });
  return (
    <View testID="sn-licence-state" style={{ marginBottom: space.sm }}>
      <Small>{l.complete ? `Licence on file${l.verified ? ', verified' : ', in review'}${l.expiry ? `, expires ${l.expiry}` : ''}.` : `Licence still needed: ${l.missing.join(', ')}.`}</Small>
      {g.outside_ontario ? <Small>{`Licence from ${g.outside_ontario}: add a main driver with an Ontario licence, or an Admin can let it go on the booking.`}</Small> : null}
      {!l.complete && g.driver_id ? LIC_KINDS.filter(([k]) => !(l as unknown as Record<string, string | null>)[k] || (l as unknown as Record<string, string | null>)[k] === 'rejected').map(([k, t]) => (
        <Button key={k} label={pending ? 'Uploading' : k === 'selfie' ? `Photograph: ${t}` : `Add: ${t} (camera or photos)`} variant="outline" busy={pending} onPress={() => up(k, true)} testID={`sn-photo-${k}`} />)) : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
}

function SignerView({ s, who, agreement, consents, terms, identity, onCancel, onSigned }: { s: SigningState; who: Signer; agreement: ReactNode; consents: Consent[]; terms: Term[]; identity: { name_confirmed: boolean; licence_seen: boolean }; onCancel: () => void; onSigned: (declined: string | null) => void }) {
  const { fn } = useCall();
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  // REQ-1428: the signing session, as on the website: a signature without it (read, initials, consents) is refused
  const [sig, setSig] = useState<EsignReady | null>(null);
  const [missing, setMissing] = useState<EsignMissing | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, run] = useRun();
  const all = consents.every((c) => ticked.has(c.code));
  const word = consents.length === 4 ? 'four' : 'three';
  const docs = who.role === 'renter' && (s.companion || (s.partners ?? []).some((x) => x.status === 'open')) ? 'all the agreements' : 'the agreement';
  const submit = () => {
    if (!all) { setErr(`Tick the ${word} statements.`); return; }
    if (!sig) { setErr(missing?.text ?? 'Finish the signing steps above.'); return; }
    setErr(null);
    run(async () => {
      const r = await fn<{ declined: string | null }>('booking.signInPerson', { booking: s.booking_id, signer: who.id, sha: s.agreement!.document_sha256,
        companionSha: who.role === 'renter' && s.companion?.status === 'open' ? s.companion.document_sha256 : null, consents: [...ticked],
        drawnPath: sig.drawnPath, session: sig.session, device: 'CarmaCars app', identity });
      if (!r.ok) { setErr(r.message); return; }
      onSigned(r.data.declined);
    });
  };
  const saved = useWhenSaved(sig, missing, submit);
  const press = () => { if (all && saved.hold()) setErr(null); else submit(); };
  return (
    <View testID="sign-now-signer">
      <Text style={[type.eyebrow, { color: color.muted }]}>Booking {s.booking_number}</Text>
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>{first(who.name)}, please read and sign</Text>
      <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>{who.role === 'renter' ? 'Your rental agreement, filled in with your booking and your details.' : 'You are an additional driver on this booking. Read the agreement and accept it.'}</Text>
      {agreement ? <Fold summary="Read the full rental agreement" open>{agreement}</Fold> : null}
      {who.role === 'renter' && s.companion ? <Small testID="sn-companion" style={{ marginBottom: space.sm }}>We rent under Blind Spot Car Rental&apos;s insurance, so your rental also has their agreement, filled in with the same booking and details. Your one signature below signs both agreements.</Small> : null}
      {who.role === 'renter' && (s.partners ?? []).some((x) => x.status === 'open') ? <Small testID="sn-partner" style={{ marginBottom: space.sm }}>Your rental also has the car owner&apos;s own agreement: {(s.partners ?? []).filter((x) => x.status === 'open').map((x) => x.title).join(', ')}. It is in your documents to read, and your one signature below signs it too.</Small> : null}
      <Card>
        <Label>Before you sign</Label>
        <Check label={`All ${word}: I agree to each statement below`} on={all} onChange={(v) => setTicked(v ? new Set(consents.map((c) => c.code)) : new Set())} testID="sn-consents-all" />
        {consents.map((c) => <Check key={c.code} label={`${c.n}. ${c.title}. ${c.text}`} on={ticked.has(c.code)} onChange={(v) => { const n = new Set(ticked); if (v) n.add(c.code); else n.delete(c.code); setTicked(n); }} />)}
      </Card>
      <EsignFlow key={`${who.id}:${s.agreement?.document_sha256 ?? ''}`} ctx={{ kind: 'in_person', booking: s.booking_id, signer: who.id }} terms={terms} docsLabel={docs} onReady={(v, m) => { setSig(v); setMissing(m ?? null); }} />
      {err ? <Appear><Notice tone="bad">{err}</Notice></Appear> : null}
      <Button label={pending || saved.waiting ? 'Signing' : who.role === 'renter' ? 'Sign the agreement' : 'Accept and sign'} busy={pending || saved.waiting} onPress={press} testID="sn-sign" />
      <Button label="Give the device back without signing" variant="outline" disabled={pending} onPress={onCancel} />
      <Small>We record the time, the device and that you signed in person with CarmaCars staff.</Small>
    </View>
  );
}

function PrepareNow({ s, reload }: { s: SigningState; reload: () => void }) {
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [err, setErr] = useState<string | null>(null);
  const can = ['pending_payment', 'confirmed', 'on_rent', 'returned', 'closed'].includes(s.status) && !s.agreement;
  return (
    <View testID="sign-now-none">
      <Text style={[type.body, { marginBottom: space.md }]}>No rental agreement is waiting for a signature on this booking yet.</Text>
      {can ? <Button label={pending ? 'Preparing the agreement' : 'Prepare the agreement to sign now'} busy={pending} testID="sign-now-prepare"
        onPress={() => run(async () => { setErr(null); const r = await fn('booking.prepareAgreementNow', { booking: s.booking_id }); if (r.ok) reload(); else setErr(r.message); })} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
}
