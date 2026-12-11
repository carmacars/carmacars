import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { claimPayload, MAX_PICKED_PHOTOS, reportNote, type AccountResponses } from '@/logic/account/shared';
import { emptyReading, FUEL_EIGHTHS, readingPayload, readingPhotos, readingProblem, readingValues, selfieLive, type ReadingState } from '@/shared';
import { locate, photoProblem, takePhoto } from '@/native';
import { color, radius, space, type } from '@/theme';
import { Appear, Badge, Busy, Button, Chip, Failed, Field, Row, Screen, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { Say, Section } from '@/ui/account/parts';

// The one-tap link of every overdue notice (/returned/[token], migration 0532): the renter's "I've returned the car" form,
// without sign-in (the booking's return link token is the key). Opening it changes nothing; the button sends it. Photos
// of the car where it was left, the time, the dashboard photo with the odometer and fuel, a selfie at the car (0910), a
// note. Everything is optional: without the reading and the selfie staff confirm the return.
type Data = AccountResponses['link.returned'];
const when = (iso: string) => new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function Returned() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api, open } = useApp();
  const r = useLoad<Data>(`link:returned:${token}`, () => api.call('link.returned', { params: { token } }));
  if (r.loading) return <Screen><Busy label="Opening" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const c = r.data.claim;
  const ph = r.data.phone_display;
  const phone = ph ? <Text accessibilityRole="link" style={{ color: color.red }} onPress={() => void Linking.openURL(`tel:${ph.replace(/[^\d+]/g, '')}`)}>{ph}</Text> : null;
  const head = (t: string) => <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>{t}</Text>;
  return (
    <Screen testID="returned-page">
      <Stack.Screen options={{ title: "I've returned the car" }} />
      <Appear>
        {!c ? (<>{head('This link does not work')}<Text style={type.lead}>It may be incomplete. Use the link in the email or text again{phone ? <>, or call us at {phone}</> : null}.</Text></>)
          : c.done ? (<>{head('Your return is recorded')}<Text style={type.lead}>Booking {c.number} is checked out. Thank you.</Text></>)
          : c.return_state === 'returned_pending_confirmation' ? (<>{head('We have your report')}
            <Text style={type.lead}>You told us the {c.car ?? 'car'} is back{c.claim ? ` (${when(c.claim.claimed_at)})` : ''}. The late notices are stopped while we check the car and confirm the return.</Text></>)
          : !c.can_report ? (<>{head('Nothing to report on this booking')}<Text style={type.lead}>Booking {c.number} is not out with you right now{phone ? <>. Questions: call us at {phone}</> : null}.</Text></>)
          : (<>{head("I've returned the car")}
            <Text style={[type.lead, { marginBottom: space.md }]}>Booking {c.number}, the {c.car ?? 'car'}, was due back {when(c.return_at)}{c.return_place ? ` at ${c.return_place}` : ''}. Tell us it is back: the late notices stop at once while we check.</Text>
            {c.status === 'confirmed' ? <Say tone="info" testID="returned-pickup-not-recorded">We never recorded your pickup. That is fine: sending this records the pickup at your booked time and your return together. Documents we are still checking, the deposit or anything owed never stop a return: we sort them out with you afterwards.</Say> : null}
            {c.claim?.status === 'denied' ? <Say tone="warn">{`We could not confirm your last report${c.claim.decision_note ? `: ${c.claim.decision_note}` : ''}. Send it again once the car is back.`}</Say> : null}
          </>)}
      </Appear>
      {c && !c.done && c.return_state !== 'returned_pending_confirmation' && c.can_report ? (<>
        <ReturnedForm token={token} />
        <Small style={{ marginTop: space.sm }}>Not back yet? Return it now or extend in your booking. The late notices go on until the car is back.</Small>
      </>) : null}
      <Button variant="ghost" label="Your bookings" onPress={() => open('/account')} style={{ marginTop: space.md }} />
    </Screen>
  );
}

interface Taken { bucket: string; path: string; uri: string }
const pad = (n: number) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return { day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes() - (d.getMinutes() % 15))}` }; };

function ReturnedForm({ token }: { token: string }) {
  const { api } = useApp();
  const [photos, setPhotos] = useState<Taken[]>([]);
  const [at, setAt] = useState(today);
  const [reading, setReading] = useState<ReadingState>(emptyReading);
  const [dashUri, setDashUri] = useState<string | null>(null);
  const [selfieUri, setSelfieUri] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const upload = async (key: string, o: { front?: boolean; library?: boolean } = {}) => {
    setErr(null);
    const shot = await takePhoto(o);
    if (!shot.ok) { setErr(photoProblem(shot)); return null; }
    setBusy(key);
    const x = await api.upload('link.returnedPhoto', { token }, shot.shot);
    setBusy(null);
    if (!x.ok) { setErr(x.message || 'The photo could not be uploaded.'); return null; }
    return { bucket: x.data.bucket ?? 'condition-photos', path: x.data.path, uri: shot.shot.uri, takenAt: shot.shot.takenAt };
  };
  const add = async (library: boolean) => { const p = await upload('photo', { library }); if (p) setPhotos((xs) => [...xs, { bucket: p.bucket, path: p.path, uri: p.uri }]); };
  const dash = async () => { const p = await upload('dashboard'); if (p) { setDashUri(p.uri); setReading((s) => ({ ...s, dash: { bucket: p.bucket, path: p.path } })); } };
  const selfie = async () => {
    const [p, fix] = await Promise.all([upload('selfie', { front: true }), locate()]);
    if (p) { setSelfieUri(p.uri); setReading((s) => ({ ...s, selfie: { bucket: p.bucket, path: p.path, taken_at: p.takenAt, live: selfieLive(Date.parse(p.takenAt)), latitude: fix?.lat ?? null, longitude: fix?.lng ?? null } })); }
  };
  const send = async () => {
    setErr(null);
    const { odometer_km: km, fuel_pct: fuel } = readingValues(reading);
    const t = new Date(`${at.day}T${at.time}:00`);
    const v = claimPayload({ returned_at: Number.isNaN(t.getTime()) ? undefined : t.toISOString(), odometer_km: km, fuel_pct: fuel, note,
      photos: [...photos.map(({ bucket, path }) => ({ bucket, path })), ...readingPhotos(reading)], reading: readingPayload(reading) });
    if (!v.ok) { setErr(v.message); return; }
    setBusy('send');
    const p = v.payload as { returned_at?: string; odometer_km?: number; fuel_pct?: number; note?: string; photos: Array<{ bucket: string; path: string; angle?: string | null }>; reading?: Record<string, unknown> };
    const x = await api.call('link.returnedSend', { params: { token }, body: { returned_at: p.returned_at, odometer_km: p.odometer_km === undefined ? undefined : String(p.odometer_km),
      fuel_pct: p.fuel_pct === undefined ? undefined : String(p.fuel_pct), note: p.note, photos: p.photos.map((y) => ({ bucket: y.bucket, path: y.path, angle: y.angle ?? undefined })), reading: p.reading } });
    setBusy(null);
    if (!x.ok) { setErr(x.message || 'The report could not be sent. Try again, or call us.'); return; }
    setDone(true);
  };

  if (done) return (
    <Section testID="returned-done" tint>
      <Text style={[type.h3, { marginBottom: space.xs }]}>Thank you, we have it</Text>
      <Text style={type.body}>Any late notices have stopped. If you gave the photos, the odometer and the fuel, your trip is completed; otherwise we check the car and confirm the return. If anything is unclear we contact you.</Text>
    </Section>
  );
  const uploading = busy !== null && busy !== 'send';
  return (
    <View testID="returned-form">
      <Section title="Photos of the car where you left it (all sides, keys)" testID="returned-photos" delay={60}>
        {photos.length ? <Wrap style={{ marginBottom: space.sm }}>{photos.map((p) => <Image key={p.path} source={{ uri: p.uri }} style={{ width: 72, height: 72, borderRadius: radius.sm }} contentFit="cover" />)}</Wrap> : null}
        <Small style={{ marginBottom: space.sm }}>{photos.length} of {MAX_PICKED_PHOTOS}</Small>
        <Button label={busy === 'photo' ? 'Uploading photos' : 'Take a photo'} variant="outline" busy={busy === 'photo'} disabled={photos.length >= MAX_PICKED_PHOTOS || uploading} onPress={() => void add(false)} />
        <Button label="Choose from my photos" variant="ghost" disabled={photos.length >= MAX_PICKED_PHOTOS || uploading} onPress={() => void add(true)} />
      </Section>
      <View testID="returned-note"><Small style={{ marginBottom: space.md }}>{reportNote(readingProblem(reading))}</Small></View>
      <Row style={{ alignItems: 'flex-start' }}>
        <WhenField label="When you returned it" mode="date" value={at.day} onChange={(d) => setAt((x) => ({ ...x, day: d }))} />
        <WhenField label="Time" mode="time" value={at.time} onChange={(t) => setAt((x) => ({ ...x, time: t }))} />
      </Row>
      <Section testID="returned-reading" delay={120}>
        <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flexShrink: 1 }]}>Odometer and fuel gauge</Text><Badge label={reading.dash ? 'Taken' : 'Needed'} tone={reading.dash ? 'ok' : 'red'} /></Row>
        {dashUri ? <Image source={{ uri: dashUri }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.sm, marginVertical: space.sm }} contentFit="cover" accessibilityLabel="Your photo of the dashboard" /> : null}
        <Button label={reading.dash ? 'Take it again' : 'Photograph the dashboard'} variant={reading.dash ? 'outline' : 'primary'} onPress={() => void dash()} busy={busy === 'dashboard'} style={{ marginTop: space.sm }} />
        <Field label="Odometer (km)" value={reading.km} onChangeText={(v) => setReading((s) => ({ ...s, km: v.replace(/[^\d,\s]/g, '') }))} keyboardType="number-pad" />
        <Text style={[type.label, { marginBottom: space.xs }]}>Fuel</Text>
        <Wrap style={{ marginBottom: space.md }}>{FUEL_EIGHTHS.map(([label, pct]) => <Chip key={pct} label={label} on={reading.fuel === String(pct)} onPress={() => setReading((s) => ({ ...s, fuel: String(pct) }))} />)}</Wrap>
        <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flexShrink: 1 }]}>A selfie in front of the car</Text><Badge label={reading.selfie ? 'Taken' : 'Needed'} tone={reading.selfie ? 'ok' : 'red'} /></Row>
        <Small>Taken now with the camera: it shows when and where you returned the car.</Small>
        {selfieUri ? <Image source={{ uri: selfieUri }} style={{ width: 140, aspectRatio: 3 / 4, borderRadius: radius.sm, marginVertical: space.sm }} contentFit="cover" accessibilityLabel="Your selfie" /> : null}
        <Button label={reading.selfie ? 'Take it again' : 'Take the selfie'} variant={reading.selfie ? 'outline' : 'primary'} onPress={() => void selfie()} busy={busy === 'selfie'} style={{ marginTop: space.sm }} />
      </Section>
      <Field label="Where are the car and keys? (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} style={{ minHeight: 96, textAlignVertical: 'top' }} />
      {err ? <Say tone="bad">{err}</Say> : null}
      <Button label={busy === 'send' ? 'Sending' : uploading ? 'Uploading photos' : "I've returned the car"} busy={busy === 'send'} disabled={busy !== null} onPress={() => void send()} testID="returned-submit" />
    </View>
  );
}
