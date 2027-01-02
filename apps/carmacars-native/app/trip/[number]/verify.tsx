import { useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { forgetLoaded, useApp, useLoad } from '@/app-state';
import { AI_NO, mayUseAi } from '@/ai-permission';
import { API_URL, fileBlob, photoProblem, takePhoto, type Shot } from '@/native';
import { ID_TARGET_BYTES, putWithProgress } from '@/shared';
import { loadTrip, type TripData } from '@/trip-data';
import { color, radius, space, type } from '@/theme';
import { Appear, Badge, Busy, Button, Card, Field, H2, Notice, P, Row, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { BOOK_NOW, bookNowWords, whenTo } from '@/logic/renter/shared';
import { StepHead } from '@/ui/renter/parts';
import { RenterTop } from '@/ui/account/top';
import { WhenField } from '@/ui/inputs';
import { Coverage, LicenceConfirm, MainDriver, Readiness } from '@/ui/renter/verify';
import { forgetTrip, useView } from '@/ui/renter/load';
import { BookNowButton, BookNowSteps } from '@/ui/renter/book-now';
import { ContactForm } from '@/ui/account/contact-form';

// The driver's licence (front and back) and a selfie, taken with the camera. Each photo goes straight to the site's
// private storage with a one-time upload link and a progress bar, is saved, then read in the background; a photo the
// read cannot use is asked for again with the reason.
type Kind = 'licence_front' | 'licence_back' | 'selfie';
const STEPS: Array<{ kind: Kind; title: string; help: string; front?: boolean }> = [
  { kind: 'licence_front', title: 'Licence, front', help: 'Lay the licence on a dark surface. All four corners visible, no glare.' },
  { kind: 'licence_back', title: 'Licence, back', help: 'The back of the same licence, all four corners visible.' },
  { kind: 'selfie', title: 'Selfie with your licence', help: 'Hold the licence beside your face. Use the front camera.', front: true }
];

export default function Verify() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api } = useApp();
  const router = useRouter();
  const trip = useLoad<TripData>(`trip:${number}`, () => loadTrip(api, number));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorAt, setErrorAt] = useState('');   // the photo or 'licence' it is about: the reason stands at that button
  const [retake, setRetake] = useState<Record<string, string | undefined>>({});
  const [taken, setTaken] = useState<Record<string, Shot | undefined>>({});
  const [sent, setSent] = useState<Record<string, number | undefined>>({});
  const [lic, setLic] = useState({ licence_number: '', licence_class: 'G', licence_issuer: 'ON', licence_expiry: '' });
  const [licSaved, setLicSaved] = useState(false);
  const [change, setChange] = useState(false);
  const [own, setOwn] = useState(false);
  const v = useView('renter.verify', number);
  const [filled, setFilled] = useState(false);
  if (v.data?.licence && !filled) { setFilled(true); setLic({ licence_number: v.data.licence.number, licence_class: v.data.licence.class, licence_issuer: v.data.licence.issuer, licence_expiry: v.data.licence.expiry }); }
  if (trip.loading) return <Screen grouped><Busy /></Screen>;
  if (!trip.data) return <TripFailed v={trip} message="This page could not be loaded." />;
  const b = trip.data.booking;
  // before the offer is accepted only the renter's licence is asked for; after, every driver's (the site's verify page)
  const early = ['requested', 'offered'].includes(b.status);
  // REQ-1420: an open request that can become an offer by itself: this page is its final step
  const path = v.data?.book_now ?? null;
  const now = bookNowWords(path);
  const drivers = b.drivers.filter((d) => !early || d.role === 'renter');
  const stateOf = (k: Kind, id: string) => b.uploads.filter((u) => u.kind === k && u.status !== 'replaced' && u.driver_id === id).at(-1) ?? null;

  // REQ-1047 (the co-owner doc 2 edit 3, "Make the driver's licence upload faster"): the photo is made about 900 KB on the phone,
  // shown at once, sent with a progress bar, saved, and only then read in the background; a photo the read cannot use
  // comes back as "take it again" while the renter carries on (the website's UploadCard does the same)
  const capture = async (k: Kind, driverId: string, o: { front?: boolean; library?: boolean }) => {
    const key = `${driverId}:${k}`;
    setError(null); setErrorAt(key);
    if (!(await mayUseAi('licence'))) { setError(AI_NO.licence); return; }
    const shot = await takePhoto({ ...o, target: ID_TARGET_BYTES });
    if (!shot.ok) { setError(photoProblem(shot)); return; }
    setTaken((t) => ({ ...t, [key]: shot.shot }));
    setRetake((r) => ({ ...r, [key]: undefined }));
    setBusy(key); setSent((x) => ({ ...x, [key]: 0 }));
    try {
      const blob = await fileBlob(shot.shot.uri);
      const slot = await api.call('trip.upload', { params: { number }, body: { kind: k, driverId, contentType: 'image/jpeg', size: blob.size } });
      if (!slot.ok) { setError(slot.message); return; }
      const url = slot.data.url.startsWith('/') ? `${API_URL}${slot.data.url}` : slot.data.url;
      const put = await putWithProgress(url, blob, { ...slot.data.headers, 'content-type': 'image/jpeg' }, (pct) => setSent((x) => ({ ...x, [key]: pct })));
      if (!put) { setError('The photo did not upload. Check your connection and try again.'); return; }
      const done = await api.call('upload.confirm', { body: { ticket: slot.data.ticket, details: undefined, later: true } });
      if (!done.ok) { setError(done.message); return; }
      forgetLoaded('trips'); forgetLoaded('renter.'); trip.reload(); v.reload();
      // the licence read, not waited on
      if (k !== 'selfie') void api.call('upload.check', { body: { ticket: slot.data.ticket } }).then((r) => {
        const again = r.ok ? (r.data as { retake?: string | null; primaryMoved?: boolean } | null) : null;
        if (again?.retake) setRetake((x) => ({ ...x, [key]: again.retake ?? undefined }));
        if (again?.retake || again?.primaryMoved) { forgetLoaded('renter.'); v.reload(); trip.reload(); }
      });
    } catch { setError('The photo did not upload. Check your connection and try again.'); } finally { setBusy(null); setSent((x) => ({ ...x, [key]: undefined })); }
  };
  const saveLicence = async () => {
    setBusy('licence'); setError(null); setErrorAt('licence');
    const r = await api.call('trip.licence', { params: { number }, body: lic });
    setBusy(null);
    if (r.ok) { setLicSaved(true); trip.reload(); v.reload(); } else setError(r.message);
  };

  // 0602: the main driver's licence is not from Ontario and nobody is added yet: that is asked first, alone
  if (v.data?.swap && !own) return (
    <Screen grouped testID="verify" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <RenterTop />
      <StepHead title="Main driver" meta={v.data.head.meta} photo={v.data.head.photo} />
      <MainDriver number={number} onOwn={() => setOwn(true)} onDone={() => { trip.reload(); v.reload(); }} />
    </Screen>
  );

  return (
    <Screen grouped testID="verify" onRefresh={trip.reload} refreshing={trip.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <RenterTop />
      <StepHead title={now ? (now.cta ? BOOK_NOW.full : now.title) : early ? 'Your driver\'s licence' : 'Licence, selfie and coverage'} meta={v.data?.head.meta} photo={v.data?.head.photo} />
      {b.status === 'offered' && v.data?.licence?.complete ? <View testID="verify-offer-ready"><Notice tone="ok" title={BOOK_NOW.readyTitle}>{BOOK_NOW.readyText}</Notice><Button label={BOOK_NOW.see} onPress={() => router.push(`/trip/${number}/offer` as never)} /></View> : null}
      <P>{now ? now.text : early ? 'Needed before you accept the offer: the front and back of your licence and a selfie holding it. A licence already on file from an earlier rental is used again while it is valid. You can pay with a credit or a debit card: choose debit when you pay.'
        : `Needed by ${whenTo(new Date(new Date(b.pickup_at).getTime() - 24 * 3600e3).toISOString())}, 24 hours before pickup.`}</P>
      {path && now ? <Card testID="verify-book-now"><BookNowSteps path={path} />{path.state === 'ready' ? <BookNowButton number={number} path={path} /> : null}</Card> : null}
      {v.data?.contact ? <Card testID="verify-contact"><H2>Your contact details</H2><ContactForm initial={v.data.contact} onSaved={() => { forgetTrip(); v.reload(); trip.reload(); }} /></Card> : null}
      <Notice>{v.data?.consent ?? 'Signing the rental agreement includes your consent to identity verification.'} Our staff who verify drivers, and our insurer where required, see these images. We delete licence and face photos 90 days after your rental ends.</Notice>
      {v.data?.asks?.map((x) => <View key={x.text} testID="licence-ask"><Notice tone="warn" title={x.title}>{x.text}</Notice></View>)}
      {v.data?.confirm.map((d) => <LicenceConfirm key={d.driver_id} number={number} d={d} onChange={d.mine ? () => setChange(true) : undefined} onDone={() => { v.reload(); trip.reload(); }} />)}
      {v.data?.licence && (v.data.licence.ask || change) ? (
        <View testID="licence-details" style={{ marginBottom: space.md }}>
          <H2>Licence details</H2>
          {licSaved ? <Notice tone="ok">Saved.</Notice> : null}
          <Small style={{ marginBottom: space.sm }}>{v.data.licence.hint}</Small>
          <Field label="Licence number" value={lic.licence_number} onChangeText={(x) => setLic({ ...lic, licence_number: x })} autoCapitalize="characters" autoCorrect={false} />
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Class" value={lic.licence_class} onChangeText={(x) => setLic({ ...lic, licence_class: x.toUpperCase() })} autoCapitalize="characters" /></View>
            <View style={{ flex: 1 }}><Field label="Province or country" value={lic.licence_issuer} onChangeText={(x) => setLic({ ...lic, licence_issuer: x })} autoCapitalize="characters" /></View>
          </Row>
          <WhenField label="Expiry date" mode="date" value={lic.licence_expiry} onChange={(x) => setLic({ ...lic, licence_expiry: x })} />
          {error && errorAt === 'licence' ? <Notice tone="bad">{error}</Notice> : null}
          <Button label="Save the details" variant="outline" onPress={() => void saveLicence()} busy={busy === 'licence'} disabled={lic.licence_number.trim().length < 3 || !lic.licence_expiry} />
        </View>) : null}
      {v.data?.licence?.complete && early && !now && b.status !== 'offered' ? <View testID="licence-complete"><Notice tone="ok" title="Licence received">Nothing more is needed before you accept the offer.</Notice></View> : null}
      {!early && v.data?.ready ? <Readiness r={v.data.ready} /> : null}
      {drivers.map((d) => (
        <View key={d.driver_id}>
          <H2>{d.full_name}</H2>
          {STEPS.map((s) => {
            const key = `${d.driver_id}:${s.kind}`;
            const u = stateOf(s.kind, d.driver_id);
            const need = !u || u.status === 'rejected' || !!retake[key];
            return (
              <Card key={s.kind} testID={`step-${s.kind}`}>
                <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}><Text style={type.h3}>{s.title}</Text><Small>{s.help}</Small></View>
                  <Badge label={!u ? 'Needed' : retake[key] ? 'Take again' : u.status === 'approved' ? 'Approved' : u.status === 'rejected' ? 'Not accepted' : 'Sent'} tone={!u || u.status === 'rejected' || retake[key] ? 'red' : u.status === 'approved' ? 'ok' : 'muted'} />
                </Row>
                {retake[key] ? <Notice tone="warn">{retake[key]}</Notice> : u?.status === 'rejected' && u.reject_reason ? <Notice tone="warn">{u.reject_reason}</Notice> : null}
                {taken[key] ? <Appear><Image source={{ uri: taken[key]!.uri }} style={{ width: '100%', aspectRatio: 16 / 10, borderRadius: radius.sm, marginTop: space.sm }} contentFit="cover" accessibilityLabel={`Your photo: ${s.title}`} /></Appear> : null}
                {sent[key] !== undefined ? (
                  <View testID={`sending-${s.kind}`} accessibilityRole="progressbar" accessibilityLabel="Sending the photo" accessibilityValue={{ min: 0, max: 100, now: sent[key] }} style={{ marginTop: space.sm }}>
                    <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden' }}><View style={{ width: `${sent[key]}%`, height: 6, backgroundColor: color.red }} /></View>
                    <Small style={{ marginTop: space.xs }}>{sent[key]! >= 100 ? 'Sent. Saving' : `Sending ${sent[key]}%`}</Small>
                  </View>) : null}
                {error && errorAt === key ? <Notice tone="bad">{error}</Notice> : null}
                <View style={{ marginTop: space.md }}>
                  <Button label={need ? 'Open the camera' : 'Take it again'} variant={need ? 'primary' : 'outline'} onPress={() => void capture(s.kind, d.driver_id, { front: s.front })} busy={busy === key} testID={`camera-${s.kind}`} />
                  {s.kind !== 'selfie' ? <Button label="Choose a photo instead" variant="outline" onPress={() => void capture(s.kind, d.driver_id, { library: true })} /> : null}
                </View>
              </Card>
            );
          })}
        </View>
      ))}
      {!early && v.data ? (<>
        <H2>Coverage for damage to the car</H2>
        <Card testID="coverage">{v.data.coverage ? <Coverage number={number} v={v.data} onDone={() => { v.reload(); trip.reload(); }} onChange={() => router.push(`/trip/${number}` as never)} />
          : <P>Tell us how you will cover damage to the car: call or message us.</P>}</Card>
      </>) : null}
      <Button label="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace(`/trip/${number}` as never))} testID="done" />
    </Screen>
  );
}
