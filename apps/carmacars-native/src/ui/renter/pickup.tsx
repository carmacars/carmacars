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
import type { UploadFile } from '@/api/client';
import { pickMedia } from '@/ui/account/media';
import { WhenField } from '@/ui/inputs';
import { useKept } from '@/ui/use-kept';
import { RenterTop } from '@/ui/account/top';
import { Select } from './booking';
import { img } from '@/ui/book/img';
import { useGo } from './parts';

// Check in at the car yourself (the site's /account/bookings/[number]/pickup with HandoverOneScreen for the renter):
// many photos, each tagged with an angle if you like, the suggested angles as a plain list (the shared ANGLES list), the
// time, the dashboard photo with the odometer and fuel, a selfie in front of the car, a note, then Check in. The same
// action as the site (trip.checkin, selfPickup): the database checks the booking, the photos and the readings.
export interface Picked { bucket: string; path: string; angle: string | null; name: string; uri: string }
export interface PhotoForm { photos: Picked[]; reading: ReadingState; note: string }
/** The camera takes one photo, the camera roll gives many at once: each is sent and shown one after the other. Answers what went wrong, or null. */
export async function addPhotos(library: boolean, put: (f: UploadFile) => Promise<string | null>): Promise<string | null> {
  const got = library ? await pickMedia(24, false) : await takePhoto().then((s) => (s.ok ? { ok: true as const, files: [s.shot] } : { ok: false as const, message: photoProblem(s) }));
  if (!got.ok) return got.message;
  const why: string[] = [];
  for (const f of got.files) { const w = await put(f); if (w) why.push(w); }
  return !why.length ? null : got.files.length > 1 ? `${why.length} of ${got.files.length} photos did not upload. ${why[0]}` : why[0]!;
}

export function SelfPickup({ number }: { number: string }) {
  const { api } = useApp();
  const go = useGo();
  const trip = useLoad<TripData>(`trip:${number}`, () => loadTrip(api, number));
  // kept on the phone: a call, the back button or a closed app loses no photo
  const [form, setForm, dropForm] = useKept<PhotoForm>(`checkin.${number}`, { photos: [], reading: emptyReading(), note: '' });
  const { photos, reading, note } = form;
  const setPhotos = (f: Picked[] | ((x: Picked[]) => Picked[])) => setForm((w) => ({ ...w, photos: typeof f === 'function' ? f(w.photos) : f }));
  const setReading = (f: ReadingState | ((x: ReadingState) => ReadingState)) => setForm((w) => ({ ...w, reading: typeof f === 'function' ? f(w.reading) : f }));
  const setNote = (v: string) => setForm((w) => ({ ...w, note: v }));
  const [opened] = useState(nowParts);
  const [day, setDay] = useState(opened.day);
  const [time, setTime] = useState(opened.time);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState('');
  // REQ-1433: the car's last check-out, to accept in one tap
  type Last = { /** this booking already has its check-in: with the team, or done */ held?: string; completed_at?: string; odometer_km?: number | null; fuel_pct?: number | null; items?: Array<{ i: number; ok: boolean; url?: string | null }>; photos?: Array<{ bucket: string; path: string; angle: string | null }> };
  const [last, setLast] = useState<Last | null>(null);
  // the page waits for that answer (6 seconds at most): a form already in use is never swapped for the question
  const [looked, setLooked] = useState(false);
  useEffect(() => {
    let open = true;
    const end = (found: Last | null) => { if (!open) return; open = false; if (found?.held) setDone(checkedIn(found.held)); setLast(found); setLooked(true); };
    const t = setTimeout(() => end(null), 6000);
    void api.call<'trip.checkinPrevious'>('trip.checkinPrevious', { params: { number }, body: { preview: true } }).then((r) => end(r.ok ? r.data as Last : null), () => end(null));
    return () => { open = false; clearTimeout(t); };
  }, [api, number]);
  if (trip.loading || !looked) return <Screen grouped><Busy /></Screen>;
  if (!trip.data) return <Failed message={trip.error ?? 'Not loaded.'} onRetry={trip.reload} />;
  const b = trip.data.booking;
  const agreement = (b as unknown as { agreement?: { status?: string } | null }).agreement;
  const signed = agreement?.status === 'signed' || agreement?.status === 'completed';

  const upload = async (key: string, o: { front?: boolean; library?: boolean } = {}) => {
    setMsg(null);
    const shot = await takePhoto(o);
    if (!shot.ok) { const p = photoProblem(shot); if (p) setMsg({ ok: false, text: p }); return null; }
    setBusy(key);
    const r = await api.upload('trip.checkinPhoto', { number }, shot.shot);
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return null; }
    return { ...r.data, uri: shot.shot.uri, takenAt: shot.shot.takenAt };
  };
  const add = async (library: boolean) => {
    setMsg(null); setBusy('photo');
    const why = await addPhotos(library, async (f) => {
      const r = await api.upload('trip.checkinPhoto', { number }, f);
      if (!r.ok) return r.message;
      setPhotos((x) => [...x, { bucket: r.data.bucket, path: r.data.path, angle: null, name: `Photo ${x.length + 1}`, uri: f.uri }]);
      return null;
    });
    setBusy(null);
    if (why) setMsg({ ok: false, text: why });
  };
  const dash = async (library: boolean) => { const p = await upload('dashboard', { library }); if (p) setReading((s) => ({ ...s, dash: { bucket: p.bucket, path: p.path } })); };
  const selfie = async () => {
    const [p, fix] = await Promise.all([upload('selfie', { front: true }), locate()]);
    if (p) setReading((s) => ({ ...s, selfie: { bucket: p.bucket, path: p.path, taken_at: p.takenAt, live: selfieLive(Date.parse(p.takenAt)), latitude: fix?.lat ?? null, longitude: fix?.lng ?? null } }));
  };
  const finished = (status: string) => {
    setDone(checkedIn(status)); dropForm();
    forgetLoaded('trip'); forgetLoaded('renter.'); trip.reload();
  };
  const accept = async () => {
    setMsg(null); setBusy('previous');
    const c = await api.call('trip.checkinPrevious', { params: { number }, body: { preview: false } });
    if (!c.ok || !c.data.photos) { setBusy(null); setMsg({ ok: false, text: c.ok ? 'The last check-out cannot be used. Tap No and upload your own check-in.' : c.message }); return; }
    const photos = c.data.photos.map(({ bucket, path, angle }) => ({ bucket, path, angle: angle ?? undefined }));
    const fuel = FUEL_EIGHTHS.map(([, p]) => p).reduce((a, p) => (Math.abs(p - (c.data.fuel_pct ?? 0)) < Math.abs(a - (c.data.fuel_pct ?? 0)) ? p : a));
    const r = await api.call('trip.checkin', { params: { number }, body: { at: undefined, note: undefined, reading: undefined, odometer_km: String(c.data.odometer_km ?? ''), fuel_pct: String(fuel), reused: true, photos } });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    finished(r.data.status);
  };
  const send = async () => {
    setMsg(null);
    const problem = readingProblem(reading);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const v = readingValues(reading);
    setBusy('submit');
    const r = await api.call('trip.checkin', { params: { number }, body: { at: torontoInstant(day, time), odometer_km: v.odometer_km, fuel_pct: v.fuel_pct, note: note.trim() || undefined,
      photos: [...photos.map(({ bucket, path, angle }) => ({ bucket, path, angle: angle ?? undefined })), ...readingPhotos(reading)], reading: readingPayload(reading), reused: undefined } });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    finished(r.data.status);
  };
  const link = (label: string, href: string) => <Text style={{ color: color.red }} onPress={() => go(href)}>{label}</Text>;
  const path = (sub: string) => `/account/bookings/${b.booking_number}/${sub}`;

  // one question first: the form opens on "No"
  const asked = last?.items?.length && typeof last.odometer_km === 'number' && typeof last.fuel_pct === 'number' && last.completed_at ? { ...last, km: last.odometer_km, at: last.completed_at, items: last.items } : null;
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
      <PhotoPicker label="Photos of the car as you get it (all sides, inside, any damage)" photos={photos} onChange={setPhotos} onAdd={(library) => void add(library)} busy={busy === 'photo'} testID="os-pickup-photos" />

      <AtField label="Picked up at" day={day} time={time} onDay={setDay} onTime={setTime} />

      <DashReading reading={reading} onChange={setReading} onDash={(library) => void dash(library)} onSelfie={() => void selfie()} busy={busy} testID="os-pickup-reading" />

      <Field label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} />
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
      <Button label={busy === 'submit' ? 'Saving' : 'Check in'} busy={busy === 'submit'} disabled={!!busy} onPress={() => void send()} testID="os-pickup-go" />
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
export function PhotoPicker({ label, photos, onChange, onAdd, busy, testID }: { label: string; photos: Picked[]; onChange: (p: Picked[]) => void; onAdd: (library: boolean) => void; busy: boolean; testID: string }) {
  const setPhotos = (f: (x: Picked[]) => Picked[]) => onChange(f(photos));
  const add = onAdd;
  return (<View testID={testID}>
      <Text style={[type.label, { marginTop: space.sm }]}>{label}</Text>
      <Row style={{ gap: space.sm, marginTop: space.xs }}>
        <Button label="Take a photo" variant="outline" busy={busy} onPress={() => add(false)} style={{ flex: 1, marginBottom: 0 }} testID={`${testID}-camera`} />
        <Button label="Camera roll" variant="outline" disabled={busy} onPress={() => add(true)} style={{ flex: 1, marginBottom: 0 }} testID={`${testID}-input`} />
      </Row>
      <Small style={{ marginTop: space.xs, marginBottom: space.sm }}>Pick many at once from the camera roll, or take them now. {photos.length ? `${photos.length} added.` : ''}{busy ? ' Uploading.' : ''}</Small>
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
        <Small style={{ marginVertical: space.xs }}>{reading.dash ? 'Dashboard photo added.' : 'From the camera roll or take it now.'}</Small>
        {reading.dash ? (
          <Row style={{ gap: space.sm, alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Odometer (km)" value={reading.km} onChangeText={(v) => setReading((s) => ({ ...s, km: v }))} keyboardType="number-pad" testID={`${testID}-km`} /></View>
            <View style={{ flex: 1 }}><Select label="Fuel" value={reading.fuel} placeholder="Pick the level" options={FUEL_EIGHTHS.map(([l, p]) => [String(p), l] as [string, string])} onChange={(v) => setReading((s) => ({ ...s, fuel: v }))} testID={`${testID}-fuel`} /></View>
          </Row>) : null}
        <Text style={[type.label, { marginTop: space.sm, marginBottom: space.xs }]}>2. Selfie in front of the car (taken now with the camera)</Text>
        <Button label={reading.selfie ? 'Take it again' : 'Take the selfie'} variant="outline" busy={busy === 'selfie'} onPress={() => selfie()} testID={`${testID}-selfie`} />
        <Small style={{ marginTop: space.xs }}>{busy === 'selfie' ? 'Uploading the selfie' : reading.selfie ? 'Selfie added.' : 'Stand in front of the car so it shows behind you.'}</Small>
      </View>

  );
}
