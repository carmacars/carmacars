import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack } from 'expo-router';
import { forgetLoaded, useApp, useLoad } from '@/app-state';
import { ANGLES, FUEL_EIGHTHS, emptyReading, readingPayload, readingPhotos, readingProblem, readingValues, selfieLive, type ReadingState } from '@/shared';
import { locate, photoProblem, takePhoto } from '@/native';
import { loadTrip, type TripData } from '@/trip-data';
import { pickupNotRecorded, shortDate, timeOptions, clock12, torontoInstant, torontoParts } from '@/logic/renter/shared';
import { color, font, radius, space, type } from '@/theme';
import { Busy, Button, Failed, Field, H1, Notice, P, Row, Screen, Small } from '@/ui/kit';
import { randomUUID } from 'expo-crypto';
import type { UploadFile } from '@/api/client';
import { MISSING, SAVING, type FormCall } from '@/logic/photo-finish';
import { finishWhenSent, forgetGroup, NOT_KEPT, picking, queueFor, saveOf, unqueue, useGroup, useSaved } from '@/photo-queue';
import { Sending } from '@/ui/sending';
import { pickMedia } from '@/ui/account/media';
import { WhenField } from '@/ui/inputs';
import { useKept } from '@/ui/use-kept';
import { RenterTop } from '@/ui/account/top';
import { DashAnswer, readDash } from '@/ui/dash-read';
import { PickupIdentityStep } from '@/ui/pickup-identity';
import { GuidedShots, skipWords } from './guided';
import { forgetTrip, useView } from './load';
import { Select } from './booking';
import { img } from '@/ui/book/img';
import { useGo } from './parts';

// Check in at the car yourself (the site's /account/bookings/[number]/pickup with HandoverOneScreen for the renter):
// many photos, each tagged with an angle if you like, the suggested angles as a plain list (the shared ANGLES list), the
// time, the dashboard photo with the odometer and fuel, a selfie in front of the car, a note, then Check in. The same
// action as the site (trip.checkin, selfPickup): the database checks the booking, the photos and the readings.
export interface Picked { bucket: string; path: string; angle: string | null; name: string; uri: string }
export interface PhotoForm { photos: Picked[]; /** picked and not at CarmaCars yet: a closed app or a lost signal loses none */ unsent: Array<UploadFile & { angle?: string }>; reading: ReadingState; note: string; /** steps of the guided check-in left out, with the reason */ skips?: Record<string, string> }
/** The form of a check-in or a return, kept on the phone: a call, the back button or a closed app loses nothing. `send` answers
 *  where a photo is (in the photo queue, or at CarmaCars for a link opened without sign-in), or what went wrong. */
export function usePhotoForm(key: string, send: (f: UploadFile) => Promise<{ bucket: string; path: string } | string>) {
  const [form, setForm, drop] = useKept<PhotoForm>(key, { photos: [], unsent: [], reading: emptyReading(), note: '' });
  const [adding, setAdding] = useState(false); const [why, setWhy] = useState<string | null>(null);
  const put = async (files: Array<UploadFile & { angle?: string }>) => {
    for (const f of files) {
      const at = await send(f);
      if (typeof at === 'string') setWhy(at);
      else setForm((w) => ({ ...w, unsent: w.unsent.filter((x) => x.uri !== f.uri), photos: [...w.photos, { ...at, angle: f.angle ?? null, name: `Photo ${w.photos.length + 1}`, uri: f.uri }] }));
    }
  };
  const run = async (f: () => Promise<void>) => { setWhy(null); setAdding(true); try { await f(); } finally { setAdding(false); } };
  return {
    form, drop, /** photos are on their way, or wait: nothing is sent without them */ waits: adding || form.unsent.length > 0,
    photos: { photos: form.photos, unsent: adding ? 0 : form.unsent.length, why, busy: adding,
      onChange: (photos: Picked[]) => { for (const x of form.photos) if (!photos.some((y) => y.path === x.path)) unqueue(x.path); setForm((w) => ({ ...w, photos })); },
      // the camera takes one photo, the camera roll gives many at once
      onAdd: (library: boolean) => void run(async () => {
        const got = library ? await pickMedia(40, false) : await takePhoto().then((x) => (x.ok ? { ok: true as const, files: [x.shot as UploadFile] } : { ok: false as const, message: photoProblem(x) }));
        if (!got.ok) { setWhy(got.message); return; }
        setForm((w) => ({ ...w, unsent: [...w.unsent, ...got.files.map(({ uri, name, type }) => ({ uri, name, type }))] }));
        await put(got.files);
      }),
      onAgain: () => void run(() => put(form.unsent)), onForget: () => { setWhy(null); setForm((w) => ({ ...w, unsent: [] })); } },
    /** one photo of the guided check-in, tagged with its step; a second one takes its place */
    shoot: (angle: string) => void run(async () => {
      const x = await takePhoto();
      if (!x.ok) { setWhy(photoProblem(x)); return; }
      const f = { uri: x.shot.uri, name: x.shot.name, type: x.shot.type, angle };
      setForm((w) => ({ ...w, photos: w.photos.filter((p) => p.angle !== angle), unsent: [...w.unsent.filter((u) => u.angle !== angle), f] }));
      await put([f]);
    }),
    setReading: (f: ReadingState | ((x: ReadingState) => ReadingState)) => setForm((w) => ({ ...w, reading: typeof f === 'function' ? f(w.reading) : f })),
    setNote: (note: string) => setForm((w) => ({ ...w, note })),
    setSkips: (skips: Record<string, string>) => setForm((w) => ({ ...w, skips }))
  };
}

export function SelfPickup({ number }: { number: string }) {
  const { api } = useApp();
  const go = useGo();
  const trip = useLoad<TripData>(`trip:${number}`, () => loadTrip(api, number));
  // REQ-1370: every photo is kept on the phone at once and sent in the background (src/photo-queue.ts); Check in waits for them
  const group = `pickup:${number}`;
  const q = useGroup(group);
  const [saveKey] = useState(randomUUID);
  const keep = async (f: UploadFile, shot: string) => {
    // the save that waits was given the photos of that moment: a later one would miss the report
    if (saveOf(group) && !saveOf(group)!.error) return SAVING;
    const path = await queueFor(group, shot, f, { via: 'trip.checkinPhoto', params: JSON.stringify({ number }) });
    return path ? { bucket: 'condition-photos', path } : NOT_KEPT;
  };
  const kept = usePhotoForm(`checkin.${number}`, (f) => picking(group, () => keep(f, 'photo')));
  const { form: { photos, reading, note }, setReading, setNote, drop } = kept;
  const [opened] = useState(nowParts);
  const [day, setDay] = useState(opened.day);
  const [time, setTime] = useState(opened.time);
  const [busy, setBusy] = useState<string | null>(null);
  const page = useView('renter.pickup', number);
  const [guided, setGuided] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState('');
  // REQ-1433: the car's last check-out, to accept in one tap
  type Last = { /** this booking already has its check-in: with the team, or done */ held?: string; completed_at?: string; odometer_km?: number | null; fuel_pct?: number | null; items?: Array<{ i: number; ok: boolean; url?: string | null }>; photos?: Array<{ bucket: string; path: string; angle: string | null }> };
  const [last, setLast] = useState<Last | null>(null);
  // the page waits for that answer (6 seconds at most): a form already in use is never swapped for the question
  const [looked, setLooked] = useState(false);
  useEffect(() => {
    let open = true;
    const end = (found: Last | null) => { if (!open) return; open = false; if (found?.held) { setDone(checkedIn(found.held)); drop(); } setLast(found); setLooked(true); };
    const t = setTimeout(() => end(null), 6000);
    void api.call<'trip.checkinPrevious'>('trip.checkinPrevious', { params: { number }, body: { preview: true } }).then((r) => end(r.ok ? r.data as Last : null), () => end(null));
    return () => { open = false; clearTimeout(t); };
  }, [api, number, drop]);
  useSaved(group, () => { kept.drop(); setDone('Thank you, we have your photos and readings.'); forgetLoaded('trip'); forgetLoaded('renter.'); trip.reload(); });
  if (trip.loading || !looked) return <Screen grouped><Busy /></Screen>;
  if (!trip.data) return <Failed message={trip.error ?? 'Not loaded.'} onRetry={trip.reload} />;
  const b = trip.data.booking;
  const agreement = (b as unknown as { agreement?: { status?: string } | null }).agreement;
  const signed = agreement?.status === 'signed' || agreement?.status === 'completed';

  const upload = async (key: string, o: { front?: boolean; library?: boolean } = {}) => {
    setMsg(null);
    const shot = await takePhoto(o);
    if (!shot.ok) { const p = photoProblem(shot); if (p) setMsg({ ok: false, text: p }); return null; }
    const at = await picking(group, () => keep(shot.shot, key));
    if (typeof at === 'string') { setMsg({ ok: false, text: at }); return null; }
    return { ...at, shot: shot.shot, takenAt: shot.shot.takenAt };
  };
  const again = (old: { path: string } | null | undefined) => { if (old) unqueue(old.path); };
  const dash = async (library: boolean) => { const p = await upload('dashboard', { library }); if (!p) return;
    again(reading.dash);
    setBusy('reading'); await readDash(setReading, { bucket: p.bucket, path: p.path }, () => api.upload('renter.dashRead', { number }, p.shot), { askFirst: true }); setBusy(null); };
  const selfie = async () => {
    const [p, fix] = await Promise.all([upload('selfie', { front: true }), locate()]);
    if (p) again(reading.selfie);
    if (p) setReading((s) => ({ ...s, selfie: { bucket: p.bucket, path: p.path, taken_at: p.takenAt, live: selfieLive(Date.parse(p.takenAt)), latitude: fix?.lat ?? null, longitude: fix?.lng ?? null } }));
  };
  const finished = (status: string) => {
    setDone(checkedIn(status)); kept.drop(); forgetGroup(group);
    forgetLoaded('trip'); forgetLoaded('renter.'); trip.reload();
  };
  const accept = async () => {
    setMsg(null); setBusy('previous');
    const c = await api.call('trip.checkinPrevious', { params: { number }, body: { preview: false } });
    if (!c.ok || !c.data.photos) { setBusy(null); setMsg({ ok: false, text: c.ok ? 'The last check-out cannot be used. Tap No and upload your own check-in.' : c.message }); return; }
    const photos = c.data.photos.map(({ bucket, path, angle }) => ({ bucket, path, angle: angle ?? undefined }));
    const fuel = FUEL_EIGHTHS.map(([, p]) => p).reduce((a, p) => (Math.abs(p - (c.data.fuel_pct ?? 0)) < Math.abs(a - (c.data.fuel_pct ?? 0)) ? p : a));
    const r = await api.call('trip.checkin', { params: { number }, body: { at: undefined, note: undefined, reading: undefined, odometer_km: String(c.data.odometer_km ?? ''), fuel_pct: String(fuel), reused: true, photos, save_key: undefined } });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    finished(r.data.status);
  };
  const send = async () => {
    setMsg(null);
    const problem = readingProblem(reading);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const v = readingValues(reading);
    const body = { at: torontoInstant(day, time), odometer_km: v.odometer_km, fuel_pct: v.fuel_pct,
      note: [note.trim(), skipWords(page.data?.steps ?? [], kept.form.skips ?? {}, (k) => photos.some((x) => x.angle === k))].filter(Boolean).join(' ') || undefined,
      photos: [...photos.map(({ bucket, path, angle }) => ({ bucket, path, angle: angle ?? undefined })), ...readingPhotos(reading)], reading: readingPayload(reading), reused: undefined, save_key: saveKey };
    if (q.onWay) { finishWhenSent(group, 'form', { call: 'route', action: 'trip.checkin', params: { number }, p: body } satisfies FormCall, `Check-in ${number}`); return; }
    const now = q.ready(body);
    if (!now) { setMsg({ ok: false, text: MISSING }); return; }
    setBusy('submit');
    const r = await api.call('trip.checkin', { params: { number }, body: now });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    finished(r.data.status);
  };
  const link = (label: string, href: string) => <Text style={{ color: color.red }} onPress={() => go(href)}>{label}</Text>;
  const path = (sub: string) => `/account/bookings/${b.booking_number}/${sub}`;

  // one question first: the form opens on "No" (and at once when this check-in already waits for its photos)
  const asked = !q.save && last?.items?.length && typeof last.odometer_km === 'number' && typeof last.fuel_pct === 'number' && last.completed_at ? { ...last, km: last.odometer_km, at: last.completed_at, items: last.items } : null;
  if (done) return <Screen grouped testID="self-pickup"><RenterTop /><Notice tone="ok">{done}</Notice></Screen>;
  return (
    <Screen grouped testID="self-pickup">
      <Stack.Screen options={{ title: `Booking ${b.booking_number}` }} />
      <RenterTop />
      <H1>Check in your car</H1>
      {asked ? <P>Does the car look as it did at its last check-out? One tap and you are done.</P> : <P>Take the photos yourself when you get the car: pick them all at once from your camera roll. We add ours if anything is missing.</P>}
      {!signed && b.status !== 'on_rent' ? <Notice tone="warn">Sign the rental agreement first: {link('sign now', path('checkout'))}.</Notice> : null}
      {pickupNotRecorded(b) ? <Notice>Your pickup time has passed. You can still check in here. Returning the car? {link('Return it here', path('returned'))}.</Notice> : null}
      {b.status === 'on_rent' ? <Notice tone="ok">Your trip has started. You can still add your check-in photos, km and fuel here: they join the pickup report.</Notice> : null}

      {asked ? (
        <View testID="os-pickup-previous" style={{ padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, marginBottom: space.md }}>
          <Text style={[type.label, { marginBottom: space.xs }]}>Last check-out, {shortDate(torontoParts(new Date(asked.at)).date)}</Text>
          <Small>Odometer {asked.km.toLocaleString('en-CA')} km, fuel {asked.fuel_pct}%.</Small>
          <Row style={{ gap: space.xs, flexWrap: 'wrap', marginVertical: space.sm }}>
            {asked.items.filter((x) => x.url).map((x) => <Image key={x.i} source={{ uri: img(x.url!) }} style={{ width: 72, height: 54, borderRadius: radius.sm, backgroundColor: color.field }} contentFit="cover" accessibilityLabel={`Photo ${x.i + 1}`} />)}
          </Row>
          {msg ? <Notice tone="bad">{msg.text}</Notice> : null}
          <Button label="Yes, this is accurate" busy={busy === 'previous'} disabled={!!busy} onPress={() => void accept()} testID="os-pickup-previous-yes" />
          <Button label="No, upload my own check-in" variant="outline" disabled={!!busy} onPress={() => { setMsg(null); setLast(null); }} testID="os-pickup-previous-no" />
        </View>) : <>
      {page.data?.steps.length ? <Button label={guided ? 'Hide the step-by-step guide' : 'Guide me step by step'} variant="outline" onPress={() => setGuided(!guided)} testID="os-pickup-guided-toggle" /> : null}
      {guided && page.data ? <GuidedShots steps={page.data.steps} count={photos.length} has={(k) => photos.some((x) => x.angle === k)} busy={kept.photos.busy} onShoot={kept.shoot} skips={kept.form.skips ?? {}} onSkips={kept.setSkips} /> : null}
      <PhotoPicker label="Photos of the car as you get it (all sides, inside, any damage)" {...kept.photos} testID="os-pickup-photos" />

      {page.data && !page.data.identity_known ? <PickupIdentityStep staff={false} last={page.data.identity} onChecked={forgetTrip}
        check={(shots) => api.form('renter.identityCheck', () => { const f = new FormData(); for (const k of ['front', 'selfie'] as const) { const s = shots[k]; if (s) f.append(k, { uri: s.uri, name: `${k}.jpg`, type: s.type } as unknown as Blob); } return f; }, { number })} /> : null}

      <AtField label="Picked up at" day={day} time={time} onDay={setDay} onTime={setTime} />

      <DashReading reading={reading} onChange={setReading} onDash={(library) => void dash(library)} onSelfie={() => void selfie()} busy={busy} testID="os-pickup-reading" />

      <Field label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} />
      <Sending group={group} />
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
      <Button label={busy === 'submit' ? 'Saving' : 'Check in'} busy={busy === 'submit'} disabled={!!busy || kept.waits || q.adding || (!!q.save && !q.save.error)} onPress={() => void send()} testID="os-pickup-go" />
      </>}
    </Screen>
  );
}

/** What the renter reads after their check-in, and when they open the page again (the site's renterDone). */
const checkedIn = (status: string) => (status === 'applied' ? 'You are checked in. Drive safely: your photos and readings are on the check-in report.'
  : 'Thank you, we have your photos and readings. A team member confirms the pickup with you shortly.');

/** The time the page opened, in Toronto, as the date and time boxes hold it. */
export function nowParts(): { day: string; time: string } {
  const p = torontoParts(new Date());
  return { day: p.date, time: `${String(Math.floor(p.minutes / 60)).padStart(2, '0')}:${String(p.minutes % 60).padStart(2, '0')}` };
}

/** The site's PhotoPicker: photos added (camera or camera roll), each with an optional angle and Remove, then the
 *  suggested angles (the shared ANGLES list) in one line (REQ-1033). */
export function PhotoPicker({ label, photos, unsent, why, onChange, onAdd, onAgain, onForget, busy, testID }: { label: string; photos: Picked[]; unsent: number; why: string | null; onChange: (p: Picked[]) => void; onAdd: (library: boolean) => void; onAgain: () => void; onForget: () => void; busy: boolean; testID: string }) {
  const setPhotos = (f: (x: Picked[]) => Picked[]) => onChange(f(photos));
  const add = onAdd;
  return (<View testID={testID}>
      <Text style={[type.label, { marginTop: space.sm }]}>{label}</Text>
      <Row style={{ gap: space.sm, marginTop: space.xs }}>
        <Button label="Take a photo" variant="outline" busy={busy} onPress={() => add(false)} style={{ flex: 1, marginBottom: 0 }} testID={`${testID}-camera`} />
        <Button label="Camera roll" variant="outline" disabled={busy} onPress={() => add(true)} style={{ flex: 1, marginBottom: 0 }} testID={`${testID}-input`} />
      </Row>
      <Small style={{ marginTop: space.xs, marginBottom: space.sm }}>Pick many at once from the camera roll, or take them now. {photos.length ? `${photos.length} added.` : ''}{busy ? ' Uploading.' : ''}</Small>
      {why || unsent ? <Notice tone={why ? 'bad' : 'warn'}>{[unsent === 1 ? 'One photo was not sent.' : unsent ? `${unsent} photos were not sent.` : null, why].filter(Boolean).join(' ')}</Notice> : null}
      {unsent ? <Row style={{ gap: space.sm, marginBottom: space.sm }}>
        <Button label="Send again" onPress={onAgain} style={{ flex: 1, marginBottom: 0 }} testID={`${testID}-again`} /><Button label="Leave out" variant="outline" onPress={onForget} style={{ flex: 1, marginBottom: 0 }} />
      </Row> : null}
      {photos.map((p, i) => (
        <Row key={p.path} style={{ gap: space.sm, alignItems: 'flex-start', marginBottom: space.sm }}>
          <Image source={{ uri: p.uri }} style={{ width: 56, height: 56, borderRadius: radius.sm, backgroundColor: color.field }} contentFit="cover" accessibilityLabel={p.name} />
          <View style={{ flex: 1 }}>
            <Select label={p.name} value={p.angle ?? ''} placeholder="Angle (optional)" options={[['', 'Angle (optional)'], ...ANGLES.map(([k, l]) => [k, l] as [string, string])]}
              onChange={(v) => setPhotos((x) => x.map((y, j) => (j === i ? { ...y, angle: v || null } : y)))} />
          </View>
          <Button label="Remove" variant="outline" onPress={() => setPhotos((x) => x.filter((_, j) => j !== i))} style={{ marginBottom: 0 }} />
        </Row>))}
      <Small style={{ marginBottom: space.md }} testID={`${testID}-angles`}><Text style={{ fontFamily: font.semi }}>Suggested angles: </Text>{ANGLES.map(([, l], i) => (i ? l.toLowerCase() : l)).join(', ')}.</Small>

  </View>);
}

/** "Picked up at" or "When you returned it": the date and the site's 15-minute time list. */
export function AtField({ label, day, time, onDay, onTime }: { label: string; day: string; time: string; onDay: (v: string) => void; onTime: (v: string) => void }) {
  return (<>
    <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
    <Row style={{ gap: space.sm, alignItems: 'flex-start' }}>
      <View style={{ flex: 1 }}><WhenField label="Date" mode="date" value={day} onChange={onDay} /></View>
      <View style={{ flex: 1 }}><Select label="Time" value={time} options={timeOptions(15, time).map((t) => [t, clock12(t)] as [string, string])} onChange={onTime} /></View>
    </Row>
  </>);
}

/** The site's DashReading: "Odometer and fuel (required)", the dashboard photo with the km and the fuel, then the selfie. */
export function DashReading({ reading, onChange, onDash, onSelfie, busy, testID }: { reading: ReadingState; onChange: (r: ReadingState) => void; onDash: (library: boolean) => void; onSelfie: () => void; busy: string | null; testID: string }) {
  const setReading = (f: (s: ReadingState) => ReadingState) => onChange(f(reading));
  const dash = onDash; const selfie = onSelfie;
  return (
      <View style={{ padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, marginBottom: space.md }} testID={testID}>
        <Text style={[type.label, { marginBottom: space.sm }]}>Odometer and fuel (required)</Text>
        <Text style={[type.label, { marginBottom: space.xs }]}>1. Photo of the dashboard: odometer and fuel gauge</Text>
        <Row style={{ gap: space.sm }}>
          <Button label="Take it now" variant="outline" busy={busy === 'dashboard'} onPress={() => dash(false)} style={{ flex: 1, marginBottom: 0 }} testID={`${testID}-dash`} />
          <Button label="Camera roll" variant="outline" disabled={busy === 'dashboard'} onPress={() => dash(true)} style={{ flex: 1, marginBottom: 0 }} />
        </Row>
        <Small style={{ marginVertical: space.xs }}>{busy === 'reading' ? 'Reading the dashboard' : reading.dash ? 'Dashboard photo added.' : 'From the camera roll or take it now.'}</Small>
        {reading.dash && busy !== 'reading' ? (<DashAnswer reading={reading} onChange={onChange} testID={testID}>
          <Row style={{ gap: space.sm, alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Odometer (km)" value={reading.km} onChangeText={(v) => setReading((s) => ({ ...s, km: v }))} keyboardType="number-pad" testID={`${testID}-km`} /></View>
            <View style={{ flex: 1 }}><Select label="Fuel" value={reading.fuel} placeholder="Pick the level" options={FUEL_EIGHTHS.map(([l, p]) => [String(p), l] as [string, string])} onChange={(v) => setReading((s) => ({ ...s, fuel: v }))} testID={`${testID}-fuel`} /></View>
          </Row></DashAnswer>) : null}
        <Text style={[type.label, { marginTop: space.sm, marginBottom: space.xs }]}>2. Selfie in front of the car (taken now with the camera)</Text>
        <Button label={reading.selfie ? 'Take it again' : 'Take the selfie'} variant="outline" busy={busy === 'selfie'} onPress={() => selfie()} testID={`${testID}-selfie`} />
        <Small style={{ marginTop: space.xs }}>{busy === 'selfie' ? 'Uploading the selfie' : reading.selfie ? 'Selfie added.' : 'Stand in front of the car so it shows behind you.'}</Small>
      </View>

  );
}
