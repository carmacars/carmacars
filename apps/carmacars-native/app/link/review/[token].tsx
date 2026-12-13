import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, Share, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { draftReview, hasInput, LIKED, LIKED_LABEL, SENTENCE_MAX, unhappy, type AccountResponses, type Liked } from '@/logic/account/shared';
import { openSite } from '@/native';
import { color, font, space, type } from '@/theme';
import { Busy, Button, Chip, Failed, Field, Screen, Small, Wrap } from '@/ui/kit';
import { Section } from '@/ui/account/parts';

// The review request's link (/review/[token], web features/reviews/ReviewHelper.tsx): three quick questions, then a
// short draft made only from the answers and the booking's facts, to change, copy and post on Google. A low star feel
// also offers "Tell us directly". Opening it changes nothing; "I already left a review" is a button.
type Helper = AccountResponses['link.review'];
type Act = 'opened' | 'copied' | 'google' | 'unhappy' | 'reviewed';

export default function ReviewLink() {
  const { token, done } = useLocalSearchParams<{ token: string; done?: string }>();
  const { api, open } = useApp();
  const r = useLoad<Helper>(`link:review:${token}`, () => api.call('link.review', { params: { token } }));
  if (r.loading) return <Screen><Busy label="Opening your review" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const h = r.data;
  return (
    <Screen testID="review-link">
      <Stack.Screen options={{ title: 'Review your trip' }} />
      {!h.ok ? (<>
        <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>This link does not work</Text>
        <Text style={type.lead}>It may be incomplete. Use the button in the email or text again{h.public_email ? <>, or write to <Text accessibilityRole="link" style={{ color: color.red }} onPress={() => void Linking.openURL(`mailto:${h.public_email}`)}>{h.public_email}</Text></> : null}.</Text>
      </>) : (<>
        <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>How was your trip, {h.first_name}?</Text>
        <Text style={[type.lead, { marginBottom: space.lg }]}>The {h.vehicle ?? 'car'}{h.days ? `, ${h.days === 1 ? '1 day' : `${h.days} days`}` : ''}. Three quick questions, then your review is ready to post on Google.</Text>
        <ReviewHelper token={token} h={h} confirmDone={done === '1'} />
      </>)}
      <Button variant="ghost" label={`Back to ${h.brand}`} onPress={() => open('/')} />
    </Screen>
  );
}

function ReviewHelper({ token, h, confirmDone }: { token: string; h: Helper; confirmDone: boolean }) {
  const { api, config } = useApp();
  const facts = useMemo(() => ({ vehicle: h.vehicle ?? null, days: h.days ?? null, delivered: !!h.delivered, staff: h.staff ?? [] }), [h]);
  const [liked, setLiked] = useState<Liked[]>([]);
  const [staff, setStaff] = useState<string[]>([]);
  const [stars, setStars] = useState<number | null>(null);
  const [sentence, setSentence] = useState('');
  const [seed, setSeed] = useState(0);
  const [text, setText] = useState('');
  const [edited, setEdited] = useState(false);
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState(!!h.reviewed);
  const [busy, setBusy] = useState(false);
  const answers = useMemo(() => ({ liked, staff, stars, sentence }), [liked, staff, stars, sentence]);
  const ready = hasInput(answers, facts);
  const draft = useMemo(() => draftReview(facts, answers, seed), [facts, answers, seed]);
  const shown = edited ? text : draft;
  const act = (a: Act) => api.call('link.reviewAct', { params: { token }, body: { act: a } });
  // counted once the page is open on a phone (a mail scanner's visit is not)
  useEffect(() => { void act('opened'); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const copy = async () => {
    const s = await Share.share({ message: shown }).catch(() => null);
    if (s && s.action !== Share.dismissedAction) { setCopied(true); void act('copied'); }
  };
  const google = async () => { void act('google'); await copy(); if (h.google_url) await openSite(h.google_url, config?.site_url); };
  const already = async () => { setBusy(true); const x = await act('reviewed'); setBusy(false); if (x.ok) setDone(true); };

  if (done) return (
    <Section testID="review-helper-done"><Text style={[type.h3, { marginBottom: space.xs }]}>Thank you, {h.first_name}</Text><Text style={type.body}>We will not ask you for a review of this trip again.</Text></Section>);
  const low = unhappy(stars);
  const subject = `Booking ${h.booking_number ?? ''}`;
  return (
    <View testID="review-helper">
      {confirmDone ? <Section testID="review-confirm-done"><Text style={[type.body, { marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>Already left a review?</Text> Press the button and we stop asking about this trip.</Text>
        <Button label="I already left a review" disabled={busy} onPress={() => void already()} testID="review-already" /></Section> : null}
      <Text style={[type.h3, { marginBottom: space.sm }]}>1. What did you like?</Text>
      <Wrap style={{ marginBottom: space.lg }}>
        {LIKED.map((k) => <Chip key={k} label={k === 'handover' ? (facts.delivered ? 'The delivery' : 'The pickup') : LIKED_LABEL[k]} on={liked.includes(k)} onPress={() => setLiked((xs) => toggle(xs, k))} testID={`chip-${k}`} />)}
        {facts.staff.map((n) => <Chip key={`staff-${n}`} label={n} on={staff.includes(n)} onPress={() => setStaff((xs) => toggle(xs, n))} testID={`chip-staff-${n}`} />)}
      </Wrap>
      <Text style={[type.h3, { marginBottom: space.sm }]}>2. How did it feel? <Text style={type.small}>(optional)</Text></Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="How did it feel, 1 to 5 stars" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.lg }}>
        {[1, 2, 3, 4, 5].map((n) => <Star key={n} n={n} on={stars !== null && n <= stars} chosen={stars === n} onPress={() => setStars(n)} />)}
        {stars !== null ? <Button variant="ghost" label="Clear" style={{ marginBottom: 0, minHeight: 40 }} onPress={() => setStars(null)} /> : null}
      </View>
      <Field label="3. One sentence in your own words (optional)" value={sentence} maxLength={SENTENCE_MAX} onChangeText={setSentence} placeholder="For example: what made the trip easy" testID="review-sentence" />

      {low ? (
        <Section testID="review-direct" tint>
          <Text style={[type.body, { marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>Something wasn&apos;t right?</Text> Tell us directly and a person will make it right.</Text>
          <Button variant="outline" label="Tell us directly" testID="review-direct-link" onPress={() => { void act('unhappy'); void Linking.openURL(h.public_email ? `mailto:${h.public_email}?subject=${encodeURIComponent(subject)}` : `${config?.site_url ?? ''}/contact`); }} />
          {h.phone_display ? <Small>or call <Text accessibilityRole="link" style={{ color: color.red }} onPress={() => void Linking.openURL(`tel:${h.phone_display!.replace(/[^0-9+]/g, '')}`)}>{h.phone_display}</Text></Small> : null}
        </Section>) : null}

      <Section title="Your review">
        {!ready ? <View testID="review-draft-empty"><Small>Tap what you liked or write a sentence, and your draft appears here. We only use what you tell us and the facts of your booking.</Small></View> : (<>
          <Field label="Your review, change anything you like" multiline value={shown} maxLength={2000} style={{ minHeight: 140, textAlignVertical: 'top' }}
            onChangeText={(t) => { setText(t); setEdited(true); setCopied(false); }} testID="review-draft" />
          <Small>Change anything you like: it is your review.</Small>
          <Button variant="outline" label="Other words" onPress={() => { setEdited(false); setSeed((s) => s + 1); setCopied(false); }} testID="review-other-words" />
          <Button variant="outline" label={copied ? 'Copied' : 'Copy'} disabled={!shown.trim()} hint={!shown.trim() ? 'Write or choose the review text first' : undefined} onPress={() => void copy()} testID="review-copy" />
          {h.google_url ? <Button label="Post on Google" onPress={() => void google()} testID="review-google" /> : null}
          <Small>{copied ? 'Copied. On Google, choose your stars and paste it in the box.' : h.google_url ? 'Post on Google copies your review and opens Google: choose your stars and paste it.' : ''}</Small>
        </>)}
        {!h.google_url ? <Small>Our Google review link is not set up yet. Copy your review and keep it for us, or send it to us directly.</Small> : null}
      </Section>
      {!confirmDone ? <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}><Small>Already left a review? </Small>
        <Button variant="outline" label="I already left a review" disabled={busy} style={{ marginBottom: 0, minHeight: 40 }} onPress={() => void already()} testID="review-already" /></View> : null}
    </View>
  );
}

function Star({ n, on, chosen, onPress }: { n: number; on: boolean; chosen: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: chosen }} accessibilityLabel={`${n} ${n === 1 ? 'star' : 'stars'}`} onPress={onPress} hitSlop={6}
      style={({ pressed }) => ({ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.9 : 1 }] })}>
      <Text style={[type.h2, { marginTop: 0, marginBottom: 0, color: on ? color.red : color.line }]}>★</Text>
    </Pressable>
  );
}
