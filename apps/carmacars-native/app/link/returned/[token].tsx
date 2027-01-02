import { stop } from '@/logic/stop';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { AtField, DashReading, PhotoPicker, nowParts, usePhotoForm } from '@/ui/renter/pickup';
import { torontoInstant } from '@/logic/renter/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { claimPayload, reportNote, type AccountResponses } from '@/logic/account/shared';
import { emptyReading, readingPayload, readingPhotos, readingProblem, readingValues, selfieLive, type ReadingState } from '@/shared';
import { locate, photoProblem, takePhoto } from '@/native';
import { readDash } from '@/ui/dash-read';
import { color, space, type } from '@/theme';
import { Appear, Busy, Button, Failed, Field, Row, Screen, Small } from '@/ui/kit';
import { Say, Section } from '@/ui/account/parts';

// The one-tap link of every overdue notice (/returned/[token], migration 0532): the renter's "I've returned the car" form,
// without sign-in (the booking's return link token is the key). Opening it changes nothing; the button sends it. Photos
// of the car where it was left, the time, the dashboard photo with the odometer and fuel, a selfie at the car (0910), a
// note. Everything is optional: without the reading and the selfie staff confirm the return.
type Data = AccountResponses['link.returned'];
// the site's when(): "Fri, Dec 18, 2026, 10:00 a.m."
// the returned page's own words (web app/returned/[token]/page.tsx): no year
const when = (iso: string) => new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function Returned() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api, open } = useApp();
  const r = useLoad<Data>(`link:returned:${token}`, () => api.call('link.returned', { params: { token } }));
  if (r.loading) return <Screen grouped><Busy label="Opening" /></Screen>;
  if (!r.data) return <Screen grouped><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const c = r.data.claim;
  const ph = r.data.phone_display;
  const phone = ph ? <Text accessibilityRole="link" style={{ color: color.red }} onPress={() => void Linking.openURL(`tel:${ph.replace(/[^\d+]/g, '')}`)}>{ph}</Text> : null;
  const head = (t: string) => <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>{t}</Text>;
  return (
    <Screen testID="returned-page" grouped>
      <Stack.Screen options={{ title: "I've returned the car" }} />
      <Appear>
        {!c ? (<>{head('This link does not work')}<Text style={type.lead}>It may be incomplete. Use the link in the email or text again{phone ? <>, or call us at {phone}</> : null}.</Text></>)
          : c.done ? (<>{head('Your return is recorded')}<Text style={type.lead}>Booking {c.number} is checked out. Thank you.</Text></>)
          : c.return_state === 'returned_pending_confirmation' ? (<>{head('We have your report')}
            <Text style={type.lead}>You told us the {c.car ?? 'car'} is back{c.claim ? ` (${when(c.claim.claimed_at)})` : ''}. The late notices are stopped while we check the car and confirm the return.</Text></>)
          : !c.can_report ? (<>{head('Nothing to report on this booking')}<Text style={type.lead}>Booking {c.number} is not out with you right now{phone ? <>. Questions: call us at {phone}</> : null}.</Text></>)
          : (<>{head("I've returned the car")}
            <Text style={[type.lead, { marginBottom: space.md }]}>Booking {c.number}, the {c.car ?? 'car'}, {new Date(c.return_at) > new Date() ? 'is' : 'was'} due back {stop(`${when(c.return_at)}${c.return_place ? ` at ${c.return_place}` : ''}`)} Tell us it is back{new Date(c.return_at) > new Date() ? ' and we check it.' : ': the late notices stop at once while we check.'}</Text>
            {c.status === 'confirmed' ? <Say tone="info" testID="returned-pickup-not-recorded">We never recorded your pickup. That is fine: sending this records the pickup at your booked time and your return together. Documents we are still checking, the deposit or anything owed never stop a return: we sort them out with you afterwards.</Say> : null}
            {c.claim?.status === 'denied' ? <Say tone="warn">{`We could not confirm your last report${c.claim.decision_note ? `: ${c.claim.decision_note}` : ''}. Send it again once the car is back.`}</Say> : null}
          </>)}
      </Appear>
      {c && !c.done && c.return_state !== 'returned_pending_confirmation' && c.can_report ? (<>
        <ReturnedForm token={token} ticketLine={!!c.ticket_line} />
        <Small style={{ marginTop: space.sm }}>Not back yet? Return it now or extend in your booking.{new Date(c.return_at) > new Date() ? '' : ' The late notices go on until the car is back.'}</Small>
      </>) : null}
      <Button variant="outline" label="Your bookings" onPress={() => open('/account')} style={{ marginTop: space.md }} />
    </Screen>
  );
}

// REQ-1552: a parking ticket on the car, photographed here. It goes on its own, at once: the return never waits for it.
function TicketLine({ token }: { token: string }) {
  const { api } = useApp();
  const [state, setState] = useState<string | null>(null);
  const pick = async (library: boolean) => {
    const shot = await takePhoto({ library });
    if (!shot.ok) { setState(photoProblem(shot)); return; }
    setState('Sending');
    const x = await api.upload('link.returnedTicket', { token }, shot.shot);
    setState(x.ok ? 'Ticket photo sent' : x.message || 'The photo could not be sent.');
  };
  return (
    <View testID="returned-ticket" style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>Was there a parking ticket on the car?</Text>
      <Row style={{ gap: space.sm }}>
        <Button label="Take a photo" variant="outline" disabled={state === 'Sending'} onPress={() => void pick(false)} style={{ flex: 1, marginBottom: 0 }} />
        <Button label="Camera roll" variant="outline" disabled={state === 'Sending'} onPress={() => void pick(true)} style={{ flex: 1, marginBottom: 0 }} />
      </Row>
      {state ? <Small style={{ marginTop: space.xs }}>{state}</Small> : null}
    </View>
  );
}

function ReturnedForm({ token, ticketLine }: { token: string; ticketLine: boolean }) {
  const { api } = useApp();
  const kept = usePhotoForm(`returned.${token.slice(-24)}`, async (f) => { const x = await api.upload('link.returnedPhoto', { token }, f); return x.ok ? { bucket: x.data.bucket ?? 'condition-photos', path: x.data.path } : x.message || 'The photo could not be uploaded.'; });
  const { form: { photos, reading, note }, setReading, setNote } = kept;
  const [at] = useState(nowParts);
  const [day, setDay] = useState(at.day);
  const [time, setTime] = useState(at.time);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // REQ-1430: the answer says whether the trip is completed or we check it first
  const [completed, setCompleted] = useState(false);

  // the same picker and dashboard reading as a check-in (src/ui/renter/pickup.tsx), sent by this link
  const upload = async (key: string, o: { front?: boolean; library?: boolean } = {}) => {
    setErr(null);
    const shot = await takePhoto(o);
    if (!shot.ok) { setErr(photoProblem(shot)); return null; }
    setBusy(key);
    const x = await api.upload('link.returnedPhoto', { token }, shot.shot);
    setBusy(null);
    if (!x.ok) { setErr(x.message || 'The photo could not be uploaded.'); return null; }
    return { bucket: x.data.bucket ?? 'condition-photos', path: x.data.path, shot: shot.shot, takenAt: shot.shot.takenAt };
  };
  const dash = async (library: boolean) => { const p = await upload('dashboard', { library }); if (!p) return;
    setBusy('reading'); await readDash(setReading, { bucket: p.bucket, path: p.path }, () => api.upload('link.returnedDash', { token }, p.shot), { askFirst: true }); setBusy(null); };
  const selfie = async () => {
    const [p, fix] = await Promise.all([upload('selfie', { front: true }), locate()]);
    if (p) setReading((s) => ({ ...s, selfie: { bucket: p.bucket, path: p.path, taken_at: p.takenAt, live: selfieLive(Date.parse(p.takenAt)), latitude: fix?.lat ?? null, longitude: fix?.lng ?? null } }));
  };
  const send = async () => {
    setErr(null);
    const { odometer_km: km, fuel_pct: fuel } = readingValues(reading);
    const v = claimPayload({ returned_at: torontoInstant(day, time), odometer_km: km, fuel_pct: fuel, note,
      photos: [...photos.map(({ bucket, path, angle }) => ({ bucket, path, angle })), ...readingPhotos(reading)], reading: readingPayload(reading) });
    if (!v.ok) { setErr(v.message); return; }
    setBusy('send');
    const p = v.payload as { returned_at?: string; odometer_km?: number; fuel_pct?: number; note?: string; photos: Array<{ bucket: string; path: string; angle?: string | null }>; reading?: Record<string, unknown> };
    const x = await api.call('link.returnedSend', { params: { token }, body: { returned_at: p.returned_at, odometer_km: p.odometer_km === undefined ? undefined : String(p.odometer_km),
      fuel_pct: p.fuel_pct === undefined ? undefined : String(p.fuel_pct), note: p.note, photos: p.photos.map((y) => ({ bucket: y.bucket, path: y.path, angle: y.angle ?? undefined })), reading: p.reading } });
    setBusy(null);
    if (!x.ok) { setErr(x.message || 'The report could not be sent. Try again, or call us.'); return; }
    const status = (x.data as { status?: string } | null)?.status;
    setCompleted(status === 'completed' || status === 'done');
    setDone(true); kept.drop();
  };

  if (done) return (
    <Section testID="returned-done" tint>
      <Text style={[type.h3, { marginBottom: space.xs }]}>Thank you, we have it</Text>
      <Text style={type.body}>{completed ? 'Your trip is completed. If anything is unclear we contact you.' : 'Any late notices have stopped. We check the car and confirm the return, and contact you if anything is unclear.'}</Text>
    </Section>
  );
  const uploading = kept.photos.busy || (busy !== null && busy !== 'send');
  return (
    <View testID="returned-form">
      <PhotoPicker label="Photos of the car where you left it (all sides, keys)" {...kept.photos} testID="returned-photos" />
      <View testID="returned-note"><Small style={{ marginBottom: space.md }}>{reportNote(readingProblem(reading))}</Small></View>
      <AtField label="When you returned it" day={day} time={time} onDay={setDay} onTime={setTime} />
      <DashReading reading={reading} onChange={setReading} onDash={(library) => void dash(library)} onSelfie={() => void selfie()} busy={busy} testID="returned-reading" />
      <Field label="Where are the car and keys? (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} style={{ minHeight: 96, textAlignVertical: 'top' }} />
      {ticketLine ? <TicketLine token={token} /> : null}
      {err ? <Say tone="bad">{err}</Say> : null}
      <Button label={busy === 'send' ? 'Sending' : uploading ? 'Uploading photos' : "I've returned the car"} busy={busy === 'send'} disabled={busy !== null || kept.waits} onPress={() => void send()} testID="returned-submit" />
    </View>
  );
}
