// Mirrors web/src/features/reviews/OutsideReviewForm.tsx
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from '../act';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, Field, Row } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { MsgNotice, Muted, Pick, fileOf, pickPhoto, type Msg, type Picked } from './_ui';

// "Add a customer review" (release 36, migration 2002): a review received outside the site, typed exactly as the
// customer gave it. Admin > Reviews and Staff > Review requests (customer service and sales).
const REVIEW_SOURCES: Array<[string, string]> = [['turo', 'Turo'], ['previous_platform', 'Previous rental platform'], ['text_message', 'Text message'], ['phone_call', 'Phone call'],
  ['email', 'Email'], ['in_person', 'In person'], ['google', 'Google']];
const blank = { reviewer_name: '', source: 'turo', received_on: '', rating: '5', vehicle_id: '', body: '' };

export const OutsideReviewForm: ClientComp<{ cars: Array<{ id: string; name: string }> }> = ({ p, ctx }) => {
  const act = useAct();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(blank);
  const [proof, setProof] = useState<Picked | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);
  if (!open) return <View style={{ alignItems: 'flex-start' }}><Button label="Add a customer review" onPress={() => setOpen(true)} testID="outside-review-open" /></View>;
  const choose = async () => { const r = await pickPhoto(); if (r && 'problem' in r) setMsg({ ok: false, text: r.problem }); else if (r) setProof(r); };
  const submit = async () => {
    setPending(true);
    const r = await act('fn', 'marketing.outsideReviewAdd', { ...v, ...(proof ? { proof: fileOf(proof) } : {}) });
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: 'Added. It shows on the car page and the search pages with its source.' }); setV(blank); setProof(null); ctx.reload();
  };
  return (
    <View testID="outside-review-form" accessibilityLabel="Add a customer review" style={{ gap: space.xs }}>
      <Muted>Only real feedback from a customer, in their own words as received. Never write or change a review for them.</Muted>
      <Field label="Reviewer (first name and last initial)" value={v.reviewer_name} onChangeText={(x) => setV({ ...v, reviewer_name: x })} placeholder="Sarah K." />
      <Pick label="Received" value={v.source} options={REVIEW_SOURCES} onChange={(x) => setV({ ...v, source: x })} testID="or-source" />
      <Row><WhenField label="Date received" mode="date" value={v.received_on} onChange={(x) => setV({ ...v, received_on: x })} testID="or-date" /></Row>
      <Pick label="Rating" value={v.rating} options={[5, 4, 3, 2, 1].map((x) => [String(x), `${x} out of 5`] as [string, string])} onChange={(x) => setV({ ...v, rating: x })} testID="or-rating" />
      <Pick label="Car (optional)" value={v.vehicle_id} options={[['', 'Not about one car'], ...p.cars.map((c) => [c.id, c.name] as [string, string])]} onChange={(x) => setV({ ...v, vehicle_id: x })} testID="or-car" />
      <Text style={[type.label, { marginBottom: space.xs }]}>Proof (optional screenshot or PDF)</Text>
      <View style={{ alignItems: 'flex-start', marginBottom: space.md }}><Button label={proof ? 'Change the screenshot' : 'Choose a screenshot'} variant="outline" onPress={() => void choose()} /></View>
      <Field label="The customer's words, as received" multiline numberOfLines={4} maxLength={3000} value={v.body} onChangeText={(x) => setV({ ...v, body: x })} />
      <MsgNotice m={msg} />
      <Row><Button label={pending ? 'Adding' : 'Add the review'} busy={pending} onPress={() => void submit()} /><Button label="Close" variant="outline" onPress={() => setOpen(false)} /></Row>
    </View>
  );
};
