import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack } from 'expo-router';
import { forgetLoaded, useApp, useLoad } from '@/app-state';
import { ANGLES, FUEL_EIGHTHS, anglesDone, emptyReading, readingPayload, readingPhotos, readingProblem, readingValues, selfieLive, type ReadingState } from '@/shared';
import { locate, photoProblem, takePhoto } from '@/native';
import { loadTrip, type TripData } from '@/trip-data';
import { pickupNotRecorded, timeOptions, clock12, torontoInstant, torontoParts } from '@/logic/renter/shared';
import { color, font, radius, space, type } from '@/theme';
import { Busy, Button, Check, Failed, Field, H1, Notice, P, Row, Screen, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { RenterTop } from '@/ui/account/top';
import { Select } from './booking';
import { useGo } from './parts';

// Check in at the car yourself (the site's /account/bookings/[number]/pickup with HandoverOneScreen for the renter):
// many photos, each tagged with an angle if you like, the suggested angles as a checklist (the shared ANGLES list), the
// time, the dashboard photo with the odometer and fuel, a selfie in front of the car, a note, then Check in. The same
// action as the site (trip.checkin, selfPickup): the database checks the booking, the photos and the readings.
interface Picked { bucket: string; path: string; angle: string | null; name: string; uri: string }

export function SelfPickup({ number }: { number: string }) {
  const { api } = useApp();
  const go = useGo();
  const trip = useLoad<TripData>(`trip:${number}`, () => loadTrip(api, number));
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [reading, setReading] = useState<ReadingState>(emptyReading);
  const [opened] = useState(() => torontoParts(new Date()));
  const [day, setDay] = useState(opened.date);
  const [time, setTime] = useState(`${String(Math.floor(opened.minutes / 60)).padStart(2, '0')}:${String(opened.minutes % 60).padStart(2, '0')}`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (trip.loading) return <Busy />;
  if (!trip.data) return <Failed message={trip.error ?? 'Not loaded.'} onRetry={trip.reload} />;
  const b = trip.data.booking;
  const agreement = (b as unknown as { agreement?: { status?: string } | null }).agreement;
  const signed = agreement?.status === 'signed' || agreement?.status === 'completed';
  const done = anglesDone(photos, ticked);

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
  const add = async (library: boolean) => { const p = await upload('photo', { library }); if (p) setPhotos((x) => [...x, { bucket: p.bucket, path: p.path, angle: null, name: `Photo ${x.length + 1}`, uri: p.uri }]); };
  const dash = async (library: boolean) => { const p = await upload('dashboard', { library }); if (p) setReading((s) => ({ ...s, dash: { bucket: p.bucket, path: p.path } })); };
  const selfie = async () => {
    const [p, fix] = await Promise.all([upload('selfie', { front: true }), locate()]);
    if (p) setReading((s) => ({ ...s, selfie: { bucket: p.bucket, path: p.path, taken_at: p.takenAt, live: selfieLive(Date.parse(p.takenAt)), latitude: fix?.lat ?? null, longitude: fix?.lng ?? null } }));
  };
  const send = async () => {
    setMsg(null);
    const problem = readingProblem(reading);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const v = readingValues(reading);
    setBusy('submit');
    const r = await api.call('trip.checkin', { params: { number }, body: { at: torontoInstant(day, time), odometer_km: v.odometer_km, fuel_pct: v.fuel_pct, note: note.trim() || undefined,
      photos: [...photos.map(({ bucket, path, angle }) => ({ bucket, path, angle: angle ?? undefined })), ...readingPhotos(reading)], reading: readingPayload(reading) } });
    setBusy(null);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.status === 'applied' ? 'You are checked in. Drive safely: your photos and readings are on the check-in report.'
      : `Thank you, we have your photos and readings. Not finished by itself yet${r.data.reason ? `: ${r.data.reason}` : ''}. A team member confirms the pickup with you shortly.` });
    forgetLoaded('trip'); forgetLoaded('renter.'); trip.reload();
  };
  const link = (label: string, href: string) => <Text style={{ color: color.red, textDecorationLine: 'underline' }} onPress={() => go(href)}>{label}</Text>;
  const path = (sub: string) => `/account/bookings/${b.booking_number}/${sub}`;

  return (
    <Screen testID="self-pickup">
      <Stack.Screen options={{ title: `Booking ${b.booking_number}` }} />
      <RenterTop />
      <H1>Check in your car</H1>
      <P>Take the photos yourself when you get the car: pick them all at once from your camera roll. We add ours if anything is missing.</P>
      {!signed && b.status !== 'on_rent' ? <Notice tone="warn">Sign the rental agreement first: {link('sign now', path('checkout'))}.</Notice> : null}
      {pickupNotRecorded(b) ? <Notice>Your pickup time has passed. You can still check in here: your photos, km and fuel are kept and we confirm the pickup. Returning the car? {link('Return it here', path('returned'))}: documents still being checked never stop a return.</Notice> : null}
      {b.status === 'on_rent' ? <Notice tone="ok">Your trip has started. You can still add your check-in photos, km and fuel here: they join the pickup report.</Notice> : null}

      <Text style={[type.label, { marginTop: space.sm }]}>Photos of the car as you get it (all sides, inside, any damage)</Text>
      <Row style={{ gap: space.sm, marginTop: space.xs }}>
        <Button label="Take a photo" variant="outline" busy={busy === 'photo'} onPress={() => void add(false)} style={{ flex: 1, marginBottom: 0 }} testID="os-pickup-photos-camera" />
        <Button label="Camera roll" variant="outline" disabled={busy === 'photo'} onPress={() => void add(true)} style={{ flex: 1, marginBottom: 0 }} testID="os-pickup-photos-input" />
      </Row>
      <Small style={{ marginTop: space.xs, marginBottom: space.sm }}>Pick many at once from the camera roll or Files (photos or PDF scans), or take them now. {photos.length ? `${photos.length} added.` : ''}{busy === 'photo' ? ' Uploading 1.' : ''}</Small>
      {photos.map((p, i) => (
        <Row key={p.path} style={{ gap: space.sm, alignItems: 'flex-start', marginBottom: space.sm }}>
          <Image source={{ uri: p.uri }} style={{ width: 56, height: 56, borderRadius: radius.sm, backgroundColor: color.field }} contentFit="cover" accessibilityLabel={p.name} />
          <View style={{ flex: 1 }}>
            <Select label={p.name} value={p.angle ?? ''} placeholder="Angle (optional)" options={[['', 'Angle (optional)'], ...ANGLES.map(([k, l]) => [k, l] as [string, string])]}
              onChange={(v) => setPhotos((x) => x.map((y, j) => (j === i ? { ...y, angle: v || null } : y)))} />
          </View>
          <Button label="Remove" variant="ghost" onPress={() => setPhotos((x) => x.filter((_, j) => j !== i))} style={{ marginBottom: 0 }} />
        </Row>))}
      <View style={{ padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, marginBottom: space.md }} testID="os-pickup-angles">
        <Text style={[type.small, { marginBottom: space.xs }]}><Text style={{ fontFamily: font.semi }}>Suggested angles</Text> ({done.size} of {ANGLES.length})</Text>
        {ANGLES.map(([k, l]) => <Check key={k} label={l} on={done.has(k)} onChange={(on) => setTicked((s) => { const n = new Set(s); if (on) n.add(k); else n.delete(k); return n; })} />)}
      </View>

      <Text style={[type.label, { marginBottom: space.xs }]}>Picked up at</Text>
      <Row style={{ gap: space.sm, alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}><WhenField label="Date" mode="date" value={day} onChange={setDay} /></View>
        <View style={{ flex: 1 }}><Select label="Time" value={time} options={timeOptions(15, time).map((t) => [t, clock12(t)] as [string, string])} onChange={setTime} /></View>
      </Row>

      <View style={{ padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, marginBottom: space.md }} testID="os-pickup-reading">
        <Text style={[type.label, { marginBottom: space.sm }]}>Odometer and fuel (required)</Text>
        <Text style={[type.label, { marginBottom: space.xs }]}>1. Photo of the dashboard: odometer and fuel gauge</Text>
        <Row style={{ gap: space.sm }}>
          <Button label="Take it now" variant="outline" busy={busy === 'dashboard'} onPress={() => void dash(false)} style={{ flex: 1, marginBottom: 0 }} testID="os-pickup-reading-dash" />
          <Button label="Camera roll" variant="outline" disabled={busy === 'dashboard'} onPress={() => void dash(true)} style={{ flex: 1, marginBottom: 0 }} />
        </Row>
        <Small style={{ marginVertical: space.xs }}>{reading.dash ? 'Dashboard photo added.' : 'From the camera roll or take it now.'}</Small>
        {reading.dash ? (
          <Row style={{ gap: space.sm, alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Odometer (km)" value={reading.km} onChangeText={(v) => setReading((s) => ({ ...s, km: v }))} keyboardType="number-pad" testID="os-pickup-reading-km" /></View>
            <View style={{ flex: 1 }}><Select label="Fuel" value={reading.fuel} placeholder="Pick the level" options={FUEL_EIGHTHS.map(([l, p]) => [String(p), l] as [string, string])} onChange={(v) => setReading((s) => ({ ...s, fuel: v }))} testID="os-pickup-reading-fuel" /></View>
          </Row>) : null}
        <Text style={[type.label, { marginTop: space.sm, marginBottom: space.xs }]}>2. Selfie in front of the car (taken now with the camera)</Text>
        <Pressable onPress={() => void selfie()} accessibilityRole="button" testID="os-pickup-reading-selfie"
          style={({ pressed }) => ({ minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: radius.md, borderWidth: 1.5, borderColor: color.ink, opacity: pressed ? 0.7 : 1 })}>
          {busy === 'selfie' ? <Busy /> : <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{reading.selfie ? 'Take it again' : 'Take the selfie'}</Text>}
        </Pressable>
        <Small style={{ marginTop: space.xs }}>{busy === 'selfie' ? 'Uploading the selfie' : reading.selfie ? 'Selfie added.' : 'Stand in front of the car so it shows behind you.'}</Small>
      </View>

      <Field label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} />
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
      <Button label={busy === 'submit' ? 'Saving' : 'Check in'} busy={busy === 'submit'} disabled={!!busy} onPress={() => void send()} testID="os-pickup-go" />
    </Screen>
  );
}
