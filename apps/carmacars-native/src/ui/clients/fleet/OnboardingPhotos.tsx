// Mirrors web/src/features/onboarding/OnboardingPhotos.tsx: the ownership permit, insurance and lender photos of each car.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from './act';
import { color, space, type } from '@/theme';
import { Badge, Button, Card, Field, H2, Notice, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import type { Viewer } from './web';
import { Small, Disclose, Select } from './parts';
import { pickPhotoOrPdf, prepareFile } from './upload';
import { NOT_KEPT, queueFor, useArrivals } from '@/photo-queue';
import { Sending } from '@/ui/sending';

interface PhotoRow { id: string; vehicle_id: string; vehicle_name: string; kind: string; label: string; mime: string | null; created_at: string;
  uploaded_by: 'owner' | 'carmacars' | null; review_status: 'waiting' | 'approved' | 'rejected'; reviewed_at: string | null; review_note: string | null; replaces: string | null }
type Msg = { ok: boolean; text: string } | null;
const STATUS: Record<PhotoRow['review_status'], string> = { waiting: 'Waiting for the check', approved: 'Approved', rejected: 'Not accepted' };
const KINDS: Array<[string, string]> = [['ownership_permit', 'Ownership permit'], ['owner_insurance_proof', 'Insurance slip'], ['finance_party_permission', 'Lender or lessor permission'],
  ['owner_id', 'Driver\'s licence'], ['lien_payout_letter', 'Lender\'s payout letter'], ['corporate_documents', 'Corporate documents'], ['uvip', 'Used Vehicle Information Package'], ['new_registration', 'New ownership permit']];
const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));

function Photo({ p, ownerId, viewer, refresh, view, say, reload, open }: { p: PhotoRow; ownerId: string; viewer: Viewer; refresh: string[]; view: string; say: (t: string) => void; reload: () => void; open: (h: string) => void }) {
  const act = useAct();
  // REQ-1370: a new photo is kept on the phone at once and sent in the background
  const group = `onboarding-photo:${p.id}`;
  useArrivals(group, (x) => { say((x.data as { back_to_review?: boolean } | null)?.back_to_review ? 'Replaced. It was approved, so it is checked again.' : 'Replaced. It waits for the check.'); reload(); });
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [mode, setMode] = useState<'remove' | 'reject' | null>(null);
  const [text, setText] = useState('');
  const staff = viewer !== 'owner';
  const done = (ok: boolean, t: string) => { setMsg({ ok, text: t }); if (ok) { setMode(null); setText(''); reload(); } };
  const call = async (name: string, body: Record<string, unknown>, okText: string) => {
    setPending(true);
    const r = await act('fn', name, body);
    const d = r.ok ? (r.data as { ok: boolean; message?: string }) : { ok: false, message: r.message };
    setPending(false);
    done(d.ok, d.ok ? okText : d.message ?? 'That did not work.');
  };
  const replace = async () => {
    const got = await pickPhotoOrPdf();
    if (!got.ok) { if (got.message) setMsg({ ok: false, text: got.message }); return; }
    setMsg(null);
    const file = await prepareFile(got.files[0]!, 2400).catch(() => null);
    if (!file || !(await queueFor(group, 'photo', file, { via: 'portal', target: 'onboarding_photo_replace', name: file.name, document_id: p.id, owner_id: ownerId, paths: JSON.stringify(refresh) }))) done(false, NOT_KEPT);
  };
  const noText = (mode === 'reject' && !text.trim()) || (mode === 'remove' && staff && text.trim().length < 3);
  return (
    <Card testID="onboarding-photo" style={{ marginBottom: space.sm }}>
      <Text style={[type.body, { fontWeight: '700' }]}>{p.label}</Text>
      <Small>{p.vehicle_name} · added {day(p.created_at)}{p.uploaded_by === 'carmacars' ? ' by CarmaCars' : p.uploaded_by === 'owner' ? (staff ? ' by the owner' : ' by you') : ''}{p.replaces ? ' · replaces an earlier one' : ''}</Small>
      <Row><View testID="onboarding-photo-status"><Badge label={STATUS[p.review_status]} tone={p.review_status === 'rejected' ? 'red' : 'muted'} /></View></Row>
      {p.review_status === 'rejected' && p.review_note ? <Small>Why: {p.review_note}</Small> : null}
      <View style={{ marginTop: space.sm }}>
        <Button label="Open" variant="outline" onPress={() => open(view)} testID="onboarding-photo-open" />
        <Button label={pending ? 'Working' : 'Replace'} variant="outline" disabled={pending} onPress={() => void replace()} testID="onboarding-photo-replace" hint={`Replace the ${p.label.toLowerCase()} of the ${p.vehicle_name}`} />
        <Button label="Remove" variant="outline" disabled={pending} onPress={() => { setMode(mode === 'remove' ? null : 'remove'); setText(''); }} testID="onboarding-photo-remove-open" />
        {staff && p.review_status !== 'approved' ? <Button label="Approve" disabled={pending} onPress={() => void call('fleet.onboardingPhotoReview', { id: p.id, decision: 'approved', note: '', paths: refresh }, 'Approved.')} testID="onboarding-photo-approve" /> : null}
        {staff && p.review_status !== 'rejected' ? <Button label="Not accepted" variant="outline" disabled={pending} onPress={() => { setMode(mode === 'reject' ? null : 'reject'); setText(''); }} testID="onboarding-photo-reject-open" /> : null}
      </View>
      {mode ? (
        <View>
          <Field label={mode === 'remove' ? (staff ? 'Why it is removed (kept in the history)' : 'Why (optional)') : 'What is wrong (the owner reads it)'} value={text} onChangeText={setText} testID="onboarding-photo-reason" />
          <Button label={mode === 'remove' ? 'Remove the photo' : 'Not accepted'} disabled={pending || noText} testID="onboarding-photo-confirm"
            onPress={() => void (mode === 'remove' ? call('fleet.onboardingPhotoRemove', { id: p.id, reason: text, paths: refresh }, 'Removed.') : call('fleet.onboardingPhotoReview', { id: p.id, decision: 'rejected', note: text, paths: refresh }, 'Marked not accepted. The owner is asked for a new one.'))} />
          {noText ? <Small>Write the reason first</Small> : null}
          <Button label="Cancel" variant="ghost" onPress={() => setMode(null)} />
        </View>
      ) : null}
      <Sending group={group} />
      {msg ? <View testID="onboarding-photo-msg"><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></View> : null}
    </Card>
  );
}

function AddPhoto({ cars, refresh, ownerId, reload }: { cars: Array<{ vehicle_id: string; name: string }>; refresh: string[]; ownerId: string; reload: () => void }) {
  const group = `onboarding-photo-add:${ownerId}`;
  useArrivals(group, () => { setMsg({ ok: true, text: 'Added. It waits for the check.' }); reload(); });
  const [car, setCar] = useState(cars[0]?.vehicle_id ?? '');
  const [kind, setKind] = useState('ownership_permit');
  const [msg, setMsg] = useState<Msg>(null);
  if (!cars.length) return null;
  const add = async () => {
    const got = await pickPhotoOrPdf();
    if (!got.ok) { if (got.message) setMsg({ ok: false, text: got.message }); return; }
    setMsg(null);
    const file = await prepareFile(got.files[0]!, 2400).catch(() => null);
    if (!file || !(await queueFor(group, kind, file, { via: 'portal', target: 'onboarding_photo_add', name: file.name, vehicle_id: car, owner_id: ownerId, kind, paths: JSON.stringify(refresh) }))) setMsg({ ok: false, text: NOT_KEPT });
  };
  return (
    <Disclose title="Add a photo for the owner">
      <Select label="Car" value={car} onChange={setCar} options={cars.map((c) => [c.vehicle_id, c.name])} />
      <Select label="What it is" value={kind} onChange={setKind} options={KINDS} />
      <Button label="Photo or PDF" variant="outline" onPress={() => void add()} testID="onboarding-photo-add" />
      <Sending group={group} />
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
    </Disclose>
  );
}

export const OnboardingPhotos: ClientComp<{ photos: PhotoRow[]; ownerId: string; viewer: Viewer; refresh: string[]; cars?: Array<{ vehicle_id: string; name: string }>; title?: string; only?: string }> = ({ p, ctx }) => {
  const { photos, ownerId, viewer, refresh, cars = [], title = 'Onboarding photos', only } = p;
  const list = photos.filter((x) => !only || x.vehicle_id === only);
  const [notice, setNotice] = useState<string | null>(null);
  const view = (x: PhotoRow) => (viewer === 'owner' ? `/owner/documents/${x.id}` : viewer === 'admin' ? `/admin/documents/${x.id}` : `/staff/documents/${x.id}`);
  return (
    <Card testID="onboarding-photos" style={{ marginBottom: space.md }}>
      <H2>{title}</H2>
      <Small>{viewer === 'owner' ? 'The ownership permit, insurance and lender photos you or we added. A wrong one? Replace it or remove it: a new photo is checked again.'
        : 'The ownership permit, insurance and lender photos of the owner\'s cars. Replace or remove any of them (kept in the history); approve or mark one not accepted. A replaced photo is checked again.'}</Small>
      {list.length ? list.map((x) => <Photo key={x.id} p={x} ownerId={ownerId} viewer={viewer} refresh={refresh} view={view(x)} say={setNotice} reload={ctx.reload} open={ctx.open} />)
        : <Small testID="onboarding-photos-none" style={{ color: color.muted }}>No photo yet.</Small>}
      {notice ? <View testID="onboarding-photo-msg"><Notice>{notice}</Notice></View> : null}
      {viewer !== 'owner' ? <AddPhoto cars={cars.filter((c) => !only || c.vehicle_id === only)} refresh={refresh} ownerId={ownerId} reload={ctx.reload} /> : null}
    </Card>
  );
};
