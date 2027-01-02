import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { color, font, radius, space, type, TITLE } from '@/theme';
import { Appear, Busy, Button, Check, Chip, Field, Notice, P, Screen, Small, Wrap } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { Section, Vh } from '@/ui/renter/parts';
import { forgetTrip, useView } from '@/ui/renter/load';
import { draftReview, hasInput, LIKED, LIKED_LABEL, SENTENCE_MAX, unhappy, type Liked, type ReviewView } from '@/logic/renter/shared';
import { pickMedia } from '@/ui/account/media';
import { RenterTop } from '@/ui/account/top';

// Review your rental (the site's /account/bookings/[number]/review): the review helper first (what they liked, a star
// feel, a sentence, then a draft to post on Google), then the review on our site, or the review already left.
const STATUS: Record<string, string> = { pending: 'With our team, not published yet', published: 'Published on the car’s page', hidden: 'Not published' };

function Stars({ value, onChange, label }: { value: number | null; onChange: (n: number) => void; label: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', gap: space.xs, marginBottom: space.sm }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: value === n }} accessibilityLabel={`${n} ${n === 1 ? 'star' : 'stars'}`} onPress={() => onChange(n)} hitSlop={6} testID={`star-${n}`}>
          <Text style={[type.d1, { color: value !== null && n <= value ? color.red : color.line }]}>★</Text><Vh>{`${n} ${n === 1 ? 'star' : 'stars'}`}</Vh>
        </Pressable>))}
    </View>
  );
}

function Helper({ number, r, onDone }: { number: string; r: ReviewView; onDone: () => void }) {
  const { api } = useApp();
  const router = useRouter();
  const h = r.helper!;
  const [liked, setLiked] = useState<Liked[]>([]);
  const [staff, setStaff] = useState<string[]>([]);
  const [stars, setStars] = useState<number | null>(null);
  const [sentence, setSentence] = useState('');
  const [seed, setSeed] = useState(0);
  const [text, setText] = useState('');
  const [edited, setEdited] = useState(false);
  const [done, setDone] = useState(h.reviewed);
  const [busy, setBusy] = useState(false);
  const facts = useMemo(() => ({ vehicle: h.vehicle, days: h.days, delivered: h.delivered, staff: h.staff }), [h]);
  const answers = useMemo(() => ({ liked, staff, stars, sentence }), [liked, staff, stars, sentence]);
  const ready = hasInput(answers, facts);
  const draft = useMemo(() => draftReview(facts, answers, seed), [facts, answers, seed]);
  const shown = edited ? text : draft;
  const act = (a: 'opened' | 'copied' | 'google' | 'reviewed' | 'unhappy') => api.call('renter.reviewHelper', { params: { number }, body: { act: a } });
  useEffect(() => { void act('opened'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  if (done) return (
    <Appear><View testID="review-helper-done"><Text style={type.h3}>Thank you, {h.first_name}</Text><P>We will not ask you for a review of this trip again.</P></View></Appear>
  );
  return (
    <View testID="review-helper">
      <Text style={[type.label, { marginBottom: space.xs }]}>1. What did you like?</Text>
      <Wrap style={{ marginBottom: space.md }}>
        {LIKED.map((k) => <Chip key={k} label={k === 'handover' ? (h.delivered ? 'The delivery' : 'The pickup') : LIKED_LABEL[k]} on={liked.includes(k)} onPress={() => setLiked((xs) => toggle(xs, k))} testID={`chip-${k}`} />)}
        {h.staff.map((n) => <Chip key={`staff-${n}`} label={n} on={staff.includes(n)} onPress={() => setStaff((xs) => toggle(xs, n))} />)}
      </Wrap>
      <Text style={[type.label, { marginBottom: space.xs }]}>2. How did it feel? <Text style={{ color: color.muted }}>(optional)</Text></Text>
      <Stars value={stars} onChange={setStars} label="How did it feel, 1 to 5 stars" />
      {stars !== null ? <Button variant="ghost" label="Clear" onPress={() => setStars(null)} /> : null}
      <Field label="3. One sentence in your own words (optional)" value={sentence} maxLength={SENTENCE_MAX} onChangeText={setSentence} placeholder="For example: what made the trip easy" testID="review-sentence" />
      {unhappy(stars) ? (
        <Notice title="Something wasn’t right?">
          <Text style={type.body}>Tell us directly and a person will make it right.</Text>
          <Button variant="outline" label="Write to us about this booking" testID="review-direct-link" onPress={() => { void act('unhappy'); router.push(`/trip/${number}/chat` as never); }} />
          {r.phone ? <Text style={type.body}>or call <Text accessibilityRole="link" style={{ color: color.red }} onPress={() => void Linking.openURL(`tel:${r.phone!.replace(/[^0-9+]/g, '')}`)}>{r.phone}</Text></Text> : null}
        </Notice>) : null}
      <Text accessibilityRole="header" style={[type.h3, { marginTop: space.md, marginBottom: space.xs }]}>Your review</Text>
      {!ready ? <Small>Tap what you liked or write a sentence, and your draft appears here. We only use what you tell us and the facts of your booking.</Small> : (<>
        <TextInput accessibilityLabel="Your review, change anything you like" multiline value={shown} maxLength={2000} onChangeText={(t) => { setText(t); setEdited(true); }} testID="review-draft"
          style={[type.body, { minHeight: 120, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.sm, textAlignVertical: 'top', color: color.ink }]} />
        <Small style={{ marginTop: space.xs }}>Change anything you like: it is your review. Press and hold the text to copy it.</Small>
        <Button variant="outline" label="Other words" testID="review-other-words" onPress={() => { setEdited(false); setSeed((s) => s + 1); }} />
        {r.google ? <Button label="Post on Google" testID="review-google" onPress={() => { void act('google'); void Linking.openURL(r.google!); }} /> : null}
        {r.google ? <Small>Post on Google opens Google: choose your stars and paste your review.</Small> : null}
      </>)}
      {!r.google ? <Small>Our Google review link is not set up yet. Copy your review and keep it for us, or send it to us directly.</Small> : null}
      <Small style={{ marginTop: space.md }}>Already left a review?</Small>
      <Button variant="outline" label="I already left a review" busy={busy} testID="review-already" onPress={async () => { setBusy(true); const x = await act('reviewed'); setBusy(false); if (x.ok) { setDone(true); onDone(); } }} />
    </View>
  );
}

/** Up to 6 photos with the review (web ReviewPhotos.tsx, 1305): the first one earns the photo reward points. */
function ReviewPhotos({ number }: { number: string }) {
  const { api } = useApp();
  const [sent, setSent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState<{ ok: boolean; text: string } | null>(null);
  const add = async () => {
    setSay(null);
    const got = await pickMedia(6 - sent, false);
    if (!got.ok) { if (got.message) setSay({ ok: false, text: got.message }); return; }
    setBusy(true);
    let n = 0; let points = 0; let why: string | null = null;
    for (const f of got.files) {
      const r = await api.upload('renter.reviewPhoto', { number }, f);
      if (!r.ok) { why = r.message; break; }
      n += 1; points = Math.max(points, r.data.points);
    }
    setBusy(false); setSent((x) => x + n);
    setSay(why ? { ok: false, text: why } : { ok: true, text: `Added to your review.${points ? ` You earn ${points} reward points.` : ''}` });
  };
  return (
    <View testID="review-photos" style={{ marginTop: space.sm }}>
      <Small>{sent ? `${sent} photo${sent === 1 ? '' : 's'} added.` : 'Add up to 6 photos of your trip to your review and earn extra reward points.'}</Small>
      <Button label={busy ? 'Sending' : 'Add photos'} variant="outline" busy={busy} disabled={sent >= 6} onPress={() => void add()} testID="review-photo-input" />
      {say ? <Notice tone={say.ok ? 'ok' : 'warn'}>{say.text}</Notice> : null}
    </View>
  );
}

function ReviewForm({ number, google }: { number: string; google: string | null }) {
  const { api } = useApp();
  const router = useRouter();
  const a = useAct();
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [consent, setConsent] = useState(true);
  const [sent, setSent] = useState(false);
  if (sent) return (
    <Appear><View testID="review-thanks">
      <Text style={type.h3}>Thank you</Text>
      <P>Your review is with our team. Once read, it appears on the car’s page{consent ? '' : ' only if you agree later'}.</P>
      {google ? <Button variant="outline" label="Also review us on Google" onPress={() => void Linking.openURL(google)} /> : null}
      <Button label="Back to the booking" onPress={() => router.replace(`/trip/${number}` as never)} />
    </View></Appear>
  );
  return (
    <View testID="review-form">
      <Text style={[type.label, { marginBottom: space.xs }]}>Your rating</Text>
      <Stars value={rating || null} onChange={setRating} label="Your rating" />
      {a.fieldErrors.rating ? <Text style={[type.small, { color: color.red }]}>{a.fieldErrors.rating}</Text> : null}
      <Field label="Title (optional)" value={title} maxLength={120} onChangeText={setTitle} error={a.fieldErrors.title} />
      <Field label="Your review (optional)" value={body} maxLength={2000} onChangeText={setBody} multiline help="The car, the pickup, the return: what should the next renter know?" error={a.fieldErrors.body} />
      <Check label="Show my review on the site with my first name" on={consent} onChange={setConsent} />
      {a.error && !Object.keys(a.fieldErrors).length ? <Notice tone="warn">{a.error}</Notice> : null}
      <Button label={a.busy ? 'Sending' : 'Send my review'} busy={!!a.busy} testID="review-send"
        onPress={() => void a.act('send', () => api.call('renter.reviewSend', { params: { number }, body: { rating, title, body, consent } })).then((r) => { if (r.ok) { setSent(true); forgetTrip(); } })} />
    </View>
  );
}

export default function Review() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const v = useView('renter.review', number);
  if (v.loading) return <Screen grouped><Busy /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const r = v.data;
  return (
    <Screen grouped testID="review" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <RenterTop />
      <Text accessibilityRole="header" style={TITLE}>Review your rental</Text>
      {r.helper ? <Section title="Review us on Google" testID="review-helper-card"><Helper number={number} r={r} onDone={forgetTrip} /></Section> : null}
      {r.helper ? <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Or review on our site</Text> : null}
      <Section testID="review-mine">
        {r.review ? (
          <View testID="review-left">
            <Text style={type.body} accessibilityLabel={`${r.review.rating} out of 5 stars`}><Text style={{ color: color.red, fontFamily: font.semi }}>{'★'.repeat(r.review.rating)}{'☆'.repeat(5 - r.review.rating)}</Text> {r.review.title ? <Text style={{ fontFamily: font.semi }}>{r.review.title}</Text> : null}</Text>
            {r.review.body ? <P>{r.review.body}</P> : null}
            <Small>Thank you. {STATUS[r.review.status] ?? r.review.status}.</Small>
            {r.review.staff_reply ? <Text style={[type.small, { marginTop: space.xs }]}><Text style={{ fontFamily: font.semi }}>Our reply:</Text> {r.review.staff_reply}</Text> : null}
            <ReviewPhotos number={number} />
            {r.google && r.review.status === 'pending' ? <Button variant="outline" label="Also review us on Google" onPress={() => void Linking.openURL(r.google!)} /> : null}
          </View>
        ) : r.can_review ? <ReviewForm number={number} google={r.google} />
          : <P>You can review this rental once it is complete and the car is back with us.</P>}
      </Section>
    </Screen>
  );
}
