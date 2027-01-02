import { useMemo, useRef, useState } from 'react';
import { useHoldsScreen } from '@/push/busy';
import { Alert, Platform, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { forgetLoaded, useAct, useApp, useLoad } from '@/app-state';
import { carPhotos, CLEANLINESS, closeupSeq, DAMAGE_KINDS, emptyDraft, firstProblem, LOCATIONS, nextDamage, reportPayload, sections, type Damage, type Draft, type JobFacts } from '@/logic/field';
import { FUEL_EIGHTHS } from '@/shared';
import { RETURN_SURE, isReturnDoubt } from '../../../../../web/src/features/handover/skip.ts';
import { clock, when } from '@/logic/format';
import { locate, openSite, photoProblem, takePhoto } from '@/native';
import { NOT_KEPT, queuePhoto, queuePhotos, sendPhoto, sendWaitingPhotos, useJobPhotos } from '@/photo-queue';
import { useKept } from '@/ui/use-kept';
import { PhotosWaiting } from '@/ui/clients/sfield/parts';
import { color, space, type } from '@/theme';
import { Badge, Busy, Button, Card, Check, Chip, Failed, Field, H2, Notice, Row, Screen, Small, Wrap } from '@/ui/kit';
import { Avatar, IconTile, Pill, RAISED } from '@/ui/look';
import { keep } from '@/logic/keep';
import { CarThumb } from '@/ui/clients/phone/work';
import type { CarPic } from '../../../../../web/src/features/phone/Phone.tsx';
import { SignaturePad } from '@/ui/inputs';
import { pickMedia } from '@/ui/account/media';

// A field job: the handover checklist. Photos of the car in any order, many at once (REQ-1371; each saved to the
// job's report in the background, with the time and the place), the odometer, fuel and keys, any damage, the licence and card
// checks, and both signatures; then one button. The database completes the pickup or the return in one step and refuses
// anything missing, exactly as on the site; an interrupted job opens where it was left.
interface Job {
  job: { id: string; kind: string; status: string; scheduled_at: string; place: string | null; instructions: string | null; started_at: string | null; completed_at: string | null };
  report_kind: 'pickup' | 'return' | 'ready' | null; details_later?: boolean;
  /** the car's picture (REQ-1323) */ pic?: CarPic | null;
  vehicle: { name: string; plate: string | null; colour: string | null; odometer_km: number | null };
  booking: null | { booking_number: string; legs?: Array<{ leg: 'pickup' | 'return'; at: string; done_at: string | null; place: string | null; job: string | null; open: boolean }>; status: string; unattended: boolean; odometer_out_km: number | null; renter: { name: string; mobile: string | null } | null; drivers: Array<{ name: string; role: string; verified: boolean }>; card?: { last4: string | null } | null; extras: string[] };
  ready: null | { identity: boolean; coverage: boolean; agreement: boolean; deposit: string; signed?: boolean };
  report: null | { odometer_km: number | null; fuel_pct: number | null; keys_count: number | null; cleanliness: string | null; completed_at: string | null; photos: Array<{ seq: number; shot: string; storage_path?: string }>; damages: Damage[]; problems: string[] };
  defaults?: { odometer_km?: number | null; fuel_pct?: number | null } | null;
}

/** Never brought back after a restart: a signature and what was looked at belong to this handover, now. */
const FRESH = ['renter_signature_ref', 'staff_signature_ref', 'licence_seen', 'card_seen', 'photos', 'closeups'];

/** Each job has its own page: what was said or signed on one never stands on the next (its check-out, opened from it). */
export default function JobPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <JobScreen key={id} id={id} />;
}

function JobScreen({ id }: { id: string }) {
  useHoldsScreen();
  const { api, config } = useApp();
  const router = useRouter();
  const job = useLoad<Job>(`field.job:${id}`, () => api.call('field.job', { params: { id } }) as Promise<{ ok: true; data: Job } | { ok: false; code: string; message: string }>);
  const { busy, error, act, setError } = useAct();
  const [block, setBlock] = useState<string | null>(null);
  const signing = useRef<{ renter?: number; staff?: number }>({});
  const [sending, setSending] = useState<{ renter?: boolean; staff?: boolean }>({});
  const [adding, setAdding] = useState(false);
  const [finished, setFinished] = useState<string | null>(null);
  // REQ-1546: a return a day or more from the booked end was refused: a tick records it
  const [doubted, setDoubted] = useState(false);
  const [here, setHere] = useState(false);
  const j = job.data;
  // REQ-1321: what was typed stays on this phone until the job is complete (an app closed in a garage loses nothing); a
  // value the server changed since then wins. The photos done are the server's plus those on this phone.
  const [kept, setKept, dropKept] = useKept<Draft | null>(j ? `field-job.${id}` : 'field-job', j ? emptyDraft(j.report, j.defaults) : null, FRESH, true);
  const q = useJobPhotos(id);
  const d: Draft | null = kept && j ? { ...kept, photos: new Set([...carPhotos(j.report?.photos).map((x) => x.storage_path ?? String(x.seq)), ...q.added]).size + q.waiting.filter((x) => x.mode === 'add').length,
    closeups: kept.damages.map((x) => x.label).filter((l) => q.has('damage_closeup', closeupSeq(l)) || j.report?.photos.some((y) => y.shot === 'damage_closeup' && y.seq === closeupSeq(l))) } : null;
  const facts: JobFacts | null = useMemo(() => (j ? { kind: j.report_kind, unattended: !!j.booking?.unattended, detailsLater: !!j.details_later, odometerOutKm: j.booking?.odometer_out_km ?? null, noCard: !j.booking?.card } : null), [j]);

  if (job.loading) return <Busy label="Loading the job" />;
  if (!j || !facts) return <Failed message={job.error ?? 'This job could not be loaded.'} onRetry={job.reload} />;
  const set = (p: Partial<Draft>) => setKept((x) => (x ? { ...x, ...p } : x));
  const run = (action: Parameters<typeof api.call<'field.act'>>[1]['body']['action'], p: Record<string, unknown>) => act(action, () => api.call('field.act', { body: { action, p: { job: id, ...p } } }));
  const title = j.report_kind === 'pickup' ? 'Hand over' : j.report_kind === 'return' ? 'Take back' : j.job.kind.replace(/_/g, ' ');
  const started = !!j.job.started_at;
  const done = !!j.job.completed_at || !!finished;

  const start = async () => {
    if (j.job.status === 'scheduled') { const a = await run('acknowledge', {}); if (!a.ok) return; }
    const s = await run('start', {});
    if (s.ok) job.reload();
  };
  const closeUp = async (x: Damage, i: number) => {
    setError(null);
    if (x.description.trim().length < 3) { setError(`Damage ${i + 1}: describe it first, then photograph it.`); return; }
    const [p, fix] = await Promise.all([takePhoto(), locate(4000)]);
    if (!p.ok) { setError(photoProblem(p)); return; }
    const ok = await queuePhoto({ job: id, seq: closeupSeq(x.label), shot: 'damage_closeup', fields: { taken_at: p.shot.takenAt, width: String(p.shot.width), height: String(p.shot.height),
      ...(fix ? { latitude: String(fix.lat), longitude: String(fix.lng) } : {}), damage_label: x.label, damages: JSON.stringify([x]) } }, p.shot);
    if (!ok) setError(NOT_KEPT);
  };
  // `adding`: the job is not completed while picked photos are still being put in the queue
  const addPhotos = async (camera: boolean) => { setError(null); setAdding(true); try { await takeIn(camera); } finally { setAdding(false); } };
  const takeIn = async (camera: boolean) => {
    // looked up while the camera opens; a photo never waits for an unanswered question about the location
    const place = Promise.race([locate(4000), new Promise<null>((none) => setTimeout(() => none(null), 6000))]);
    const at = async () => { const fix = await place; return { taken_at: new Date().toISOString(), ...(fix ? { latitude: String(fix.lat), longitude: String(fix.lng) } : {}) }; };
    if (!camera) {
      const x = await pickMedia(24, false);
      if (!x.ok) { if (x.message) setError(x.message); } else if (!(await queuePhotos(id, await at(), x.files))) setError(NOT_KEPT);
      return;
    }
    // the camera opens again after each photo until it is closed
    for (;;) {
      const p = await takePhoto();
      if (!p.ok) { setError(photoProblem(p)); return; }
      if (!(await queuePhotos(id, await at(), [p.shot]))) { setError(NOT_KEPT); return; }
      if (Platform.OS === 'web') return; // the preview has no camera to close
      await new Promise((done) => setTimeout(done, 700)); // the iPhone drops a camera asked for while the last one still slides away
    }
  };
  const sign = async (who: 'renter' | 'staff', file: string | null) => {
    if (!file) { signing.current[who] = (signing.current[who] ?? 0) + 1; setSending((x) => ({ ...x, [who]: false })); set(who === 'renter' ? { renter_signature_ref: null } : { staff_signature_ref: null }); return; }
    // each new stroke is a new picture: only the newest one counts
    const mine = (signing.current[who] = (signing.current[who] ?? 0) + 1);
    set(who === 'renter' ? { renter_signature_ref: null } : { staff_signature_ref: null });
    setSending((x) => ({ ...x, [who]: true }));
    const r = await sendPhoto({ job: id, seq: who === 'renter' ? 900 : 901, shot: `signature_${who}`, fields: { taken_at: new Date().toISOString() } }, { uri: file, name: `signature-${who}.png`, type: 'image/png' });
    if (signing.current[who] !== mine) return;
    setSending((x) => ({ ...x, [who]: false }));
    if (r.ok) set(who === 'renter' ? { renter_signature_ref: r.key } : { staff_signature_ref: r.key }); else setError(r.message);
  };
  const save = async () => { if (d) await run('save_report', { report: reportPayload(facts, d) }); };
  const complete = async () => {
    if (!d) return;
    const problem = firstProblem(facts, d);
    if (problem) { setError(problem); return; }
    if (adding) { setError('Wait for the photos you just added.'); return; }
    if (q.refused.length) { setError('A photo was refused. Take it again or remove it first.'); return; }
    if (q.waiting.length) { sendWaitingPhotos(); setError(`Wait for the photos to finish sending (${q.waiting.length} left).`); return; }
    const r = await run(j.report_kind === 'pickup' ? 'complete_handover' : 'complete_return', { report: reportPayload(facts, d, here) });
    if (!r.ok && isReturnDoubt(r.message)) setDoubted(true);
    if (r.ok) { dropKept(); forgetLoaded('field.'); setFinished(j.report_kind === 'pickup' ? 'The car is handed over. The renter\'s trip has started.' : 'The car is back. The return is recorded.'); }
  };
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/' as never));
  const stop = async () => { const r = await run('block_handover', { reason: block ?? '' }); if (r.ok) { forgetLoaded('field.'); leave(); } };
  const foot = started && !done && !!d && (j.report_kind === 'pickup' || j.report_kind === 'return');
  const parts = d ? sections(facts, d) : [];
  const partDone = (k: string) => parts.find((s) => s.key === k)?.done ?? false;
  const head = (k: string, t: string) => <Row style={{ justifyContent: 'space-between', marginTop: space.lg, marginBottom: space.sm }}><Text style={[type.h2, { flexShrink: 1 }]}>{t}</Text><View style={{ flexShrink: 0 }}><Badge label={partDone(k) ? 'Done' : 'To do'} tone={partDone(k) ? 'ok' : 'red'} /></View></Row>;

  return (
    <Screen grouped testID="field-job" onRefresh={job.reload} refreshing={job.refreshing}
      footer={foot && d ? (<>
        {/* the reason stands at the button: at the top of the page nobody at the signatures saw it */}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        {doubted ? <Check label={RETURN_SURE} on={here} onChange={setHere} testID="return-here" /> : null}
        <Button label={j.report_kind === 'pickup' ? 'Complete the handover' : 'Complete the return'} onPress={() => void complete()} busy={busy === 'complete_handover' || busy === 'complete_return'} testID="complete" />
        {firstProblem(facts, d) && firstProblem(facts, d) !== error ? <Small style={{ textAlign: 'center' }}>{firstProblem(facts, d)}</Small> : null}
      </>) : undefined}>
      <Stack.Screen options={{ title }} />
      <View style={[RAISED, { padding: 14, gap: 10, marginBottom: 12 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {j.pic ? <CarThumb pic={j.pic} w={92} /> : <IconTile icon={j.report_kind === 'return' ? 'swap' : 'key'} size={44} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 }}><Text accessibilityRole="header" style={type.h3}>{title}</Text><Text style={type.h3}>{clock(j.job.scheduled_at)}</Text></View>
            <Text style={type.body}>{keep(j.vehicle.name)}</Text></View>
        </View>
        <Small>{[j.vehicle.plate, j.vehicle.colour, j.job.place].filter(Boolean).join(' · ')}</Small>
        {started && !done && parts.length ? <View accessible accessibilityRole="progressbar" accessibilityLabel={`${parts.filter((x) => x.done).length} of ${parts.length} parts done`} style={{ flexDirection: 'row', gap: 4 }}>
          {parts.map((x) => <View key={x.key} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: x.done ? color.ok : color.hair }} />)}</View> : null}
      </View>
      {error && !foot ? <Notice tone="bad">{error}</Notice> : null}
      {finished ? <Notice tone="ok" title="Done">{finished}</Notice> : null}
      {j.booking ? (
        <Card style={{ marginTop: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar name={j.booking.renter?.name ?? 'Renter'} size={40} />
            <View style={{ flex: 1, minWidth: 0 }}><Text style={type.h3}>{j.booking.renter?.name ?? 'Renter'}</Text><Small>{keep(j.booking.booking_number)}</Small></View>
          </View>
          {/* REQ-1537: both legs of the rental, each opening its own job */}
          {(j.booking.legs ?? []).map((l) => <View key={l.leg} testID={`job-leg-${l.leg}`} style={{ marginTop: space.sm }}>
            <Text style={type.body}>{`${l.leg === 'pickup' ? 'Check-in' : 'Check-out'}: ${when(l.at)}${l.done_at ? ' · done' : ''}`}</Text>
            {l.place ? <Small>{l.place}</Small> : null}
            {l.open && l.job && l.job !== id ? <Button size="sm" variant="ghost" flat label={l.leg === 'pickup' ? 'Open the check-in' : 'Open the check-out'} onPress={() => router.push(`/field/job/${l.job}` as never)} testID={`open-leg-${l.leg}`} /> : null}
          </View>)}
          {j.booking.drivers.length ? <Wrap style={{ marginTop: space.sm }}>{j.booking.drivers.map((x) => <Pill key={x.name} label={`${x.role === 'renter' ? 'Driver' : 'Additional driver'}: ${x.name}${x.verified ? ' · verified' : ' · not verified'}`} tone={x.verified ? 'ok' : 'red'} />)}</Wrap> : null}
          {j.ready ? <Wrap style={{ marginTop: space.sm }}>
            <Pill label={j.ready.identity ? 'Identity ok' : 'Identity missing'} tone={j.ready.identity ? 'ok' : 'red'} />
            <Pill label={j.ready.agreement ? 'Agreement signed' : 'Agreement not signed'} tone={j.ready.agreement ? 'ok' : 'red'} />
            <Pill label={`Deposit ${j.ready.deposit.replace(/_/g, ' ')}`} tone={['taken', 'waived', 'none'].includes(j.ready.deposit) ? 'ok' : 'red'} />
          </Wrap> : null}
          {j.booking.extras.length ? <Small style={{ marginTop: space.sm }}>To put in the car: {j.booking.extras.join(', ')}</Small> : null}
        </Card>
      ) : null}
      {j.job.instructions ? <Notice title="Instructions">{j.job.instructions}</Notice> : null}

      {done ? <Button label="Back to today" onPress={leave} /> : !started ? (
        <Button label="Start this job" onPress={() => void start()} busy={busy === 'start' || busy === 'acknowledge'} testID="start" />
      ) : j.report_kind !== 'pickup' && j.report_kind !== 'return' ? (
        <Notice tone="warn" title="This job's checklist is on carmacars.ca"><Button label="Open it" onPress={() => void openSite(`/staff/field/jobs/${id}`, config?.site_url)} /></Notice>
      ) : !d ? <Busy /> : (<>
        {head('photos', d.photos ? `Photos (${d.photos})` : 'Photos')}
        <Small style={{ marginBottom: space.sm }}>All sides, inside, the dashboard and any damage, in any order. The camera opens again after each photo: close it when you are done.</Small>
        <Button label="Take photos" onPress={() => void addPhotos(true)} disabled={adding} testID="shoot-photos" />
        <Button label="Pick many from the camera roll" variant="outline" onPress={() => void addPhotos(false)} disabled={adding} testID="add-photos" />
        <PhotosWaiting job={id} />

        {head('readings', 'Odometer, fuel and keys')}
        <Field label="Odometer (km)" value={d.odometer_km} onChangeText={(v) => set({ odometer_km: v.replace(/[^\d,\s]/g, '') })} keyboardType="number-pad" testID="odometer" help={j.booking?.odometer_out_km ? `At pickup: ${j.booking.odometer_out_km.toLocaleString('en-CA')} km` : undefined} />
        <Text style={[type.label, { marginBottom: space.xs }]}>Fuel</Text>
        <Wrap>{FUEL_EIGHTHS.map(([label, pct]) => <Chip key={pct} label={label} on={d.fuel_pct === pct} onPress={() => set({ fuel_pct: pct })} />)}</Wrap>
        <Text style={[type.label, { marginTop: space.md, marginBottom: space.xs }]}>Keys</Text>
        <Wrap>{[1, 2, 3].map((n) => <Chip key={n} label={String(n)} on={d.keys_count === n} onPress={() => set({ keys_count: n })} />)}</Wrap>
        <Text style={[type.label, { marginTop: space.md, marginBottom: space.xs }]}>Cleanliness</Text>
        <Wrap>{CLEANLINESS.map(([v, label]) => <Chip key={v} label={label} on={d.cleanliness === v} onPress={() => set({ cleanliness: v })} />)}</Wrap>

        {head('damage', `Damage (${d.damages.length})`)}
        {d.damages.map((x, i) => (
          <Card key={i}>
            <Wrap>{LOCATIONS.map((l) => <Chip key={l} label={l} on={x.location === l} onPress={() => set({ damages: d.damages.map((y, k) => (k === i ? { ...y, location: l } : y)) })} />)}</Wrap>
            <Wrap style={{ marginVertical: space.sm }}>{DAMAGE_KINDS.map((k) => <Chip key={k} label={k} on={x.kind === k} onPress={() => set({ damages: d.damages.map((y, n) => (n === i ? { ...y, kind: k } : y)) })} />)}</Wrap>
            <Field label="What it is" value={x.description} onChangeText={(v) => set({ damages: d.damages.map((y, n) => (n === i ? { ...y, description: v } : y)) })} placeholder="4 cm scratch, left of the plate" />
            <Check label="New since the last report" on={x.is_new} onChange={(v) => set({ damages: d.damages.map((y, n) => (n === i ? { ...y, is_new: v } : y)) })} />
            <Row><Button label={d.closeups.includes(x.label) ? 'Photographed: take again' : 'Photograph it'} variant="outline" onPress={() => void closeUp(x, i)} style={{ flex: 1 }} testID={`closeup-${x.label}`} />{/* what is on the report stays on it */ d.closeups.includes(x.label) || j.report?.damages.some((y) => y.label === x.label) ? null : <Button label="Remove" variant="outline" onPress={() => set({ damages: d.damages.filter((_, n) => n !== i) })} style={{ flex: 1 }} />}</Row>
          </Card>
        ))}
        <Button label="Add damage" variant="outline" onPress={() => set({ damages: [...d.damages, { label: nextDamage(d.damages), location: 'other', description: '', kind: 'scratch', size_cm: null, position: null, is_new: true }] })} testID="add-damage" />

        {parts.some((s) => s.key === 'checks') ? (<>
          {head('checks', 'Licence and card')}
          <Check label="I saw the driver's licence and it matches the booking" on={d.licence_seen} onChange={(v) => set({ licence_seen: v })} testID="licence-seen" />
          {facts?.noCard ? null : <Check label="I saw the card and it is in the renter's name" on={d.card_seen} onChange={(v) => set({ card_seen: v })} testID="card-seen" />}
        </>) : null}

        {head('signatures', 'Signatures')}
        {!facts.unattended && !facts.detailsLater ? (<>
          {j.report_kind === 'return' ? <Check label="The renter is here" on={d.renter_present} onChange={(v) => set({ renter_present: v })} /> : null}
          {d.renter_present && !d.renter_declined_to_sign ? <SignaturePad as="file" label={`${j.booking?.renter?.name ?? 'The renter'} signs`} onSigned={(f) => void sign('renter', f)} /> : null}
          {sending.renter ? <Small>Saving the signature. With no signal, stay on this page until it is saved.</Small> : d.renter_signature_ref ? <Small style={{ color: color.ok }}>Renter's signature saved.</Small> : null}
          {j.report_kind === 'return' && d.renter_present ? (<>
            <Check label="The renter would not sign" on={d.renter_declined_to_sign} onChange={(v) => set({ renter_declined_to_sign: v })} />
            {d.renter_declined_to_sign ? <Field label="Why" value={d.renter_decline_reason} onChangeText={(v) => set({ renter_decline_reason: v })} /> : null}
          </>) : null}
        </>) : <Small>No renter signature on this one.</Small>}
        <SignaturePad as="file" label="You sign, for CarmaCars" onSigned={(f) => void sign('staff', f)} />
        {sending.staff ? <Small>Saving the signature. With no signal, stay on this page until it is saved.</Small> : d.staff_signature_ref ? <Small style={{ color: color.ok }}>Your signature saved.</Small> : null}
        <Field label="Notes (optional)" value={d.notes} onChangeText={(v) => set({ notes: v })} multiline />
        <Button label="Save and finish later" variant="outline" onPress={() => void save()} busy={busy === 'save_report'} />
        {j.report_kind === 'pickup' ? (block === null ? <Button label="The car cannot go out" variant="outline" onPress={() => setBlock('')} /> : (<>
          <Field label="Why the handover is stopped" value={block} onChangeText={setBlock} multiline />
          <Button label="Stop the handover" variant="danger" onPress={() => Alert.alert('Stop this handover?', 'The office is told at once.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Stop it', style: 'destructive', onPress: () => void stop() }])} disabled={block.trim().length < 5} busy={busy === 'block_handover'} />
        </>)) : null}
        <Small style={{ marginTop: space.sm }}>Started {when(j.job.started_at)}</Small>
      </>)}
    </Screen>
  );
}
