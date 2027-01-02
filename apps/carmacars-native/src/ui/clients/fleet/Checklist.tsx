// Mirrors web/src/features/checkins/Checklist.tsx (CheckinChecklist): the check-in visit checklist.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from './act';
import { color, space, type } from '@/theme';
import { Button, Card, Chip, Field, Notice, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Small } from './parts';
import { CHECKIN_ANGLES, issuesOf, missingAngles, serviceWords, type NextService, type Photo } from './web';
import { pickPhotos } from './upload';
import { finishWhenSent, forgetGroup, NOT_KEPT, queuePhoto, removePhoto, useGroup } from '@/photo-queue';

interface Props { visitId: string; bookingId: string; currentKm: number | null; next: NextService | null; refresh?: string[] }

export const CheckinChecklist: ClientComp<Props> = ({ p, ctx }) => {
  const { visitId, bookingId, currentKm, next } = p;
  const act = useAct();
  // REQ-1370: a photo is sent in the background (src/photo-queue.ts); Save waits for them
  const group = `checkin:${visitId}`;
  const q = useGroup(group);
  const onWay = (angle: string) => q.waiting.some((x) => x.shot === angle);
  const photos: Photo[] = [...new Map(q.got.map((x) => [x.tag, { angle: x.tag, bucket: 'condition-photos', path: x.key }])).values(),
    ...q.waiting.map((x) => ({ angle: x.shot, bucket: '', path: '' }))];
  const [km, setKm] = useState('');
  const [damage, setDamage] = useState<boolean | null>(null);
  const [damageNote, setDamageNote] = useState('');
  const [tread, setTread] = useState('');
  const [fluids, setFluids] = useState<boolean | null>(null);
  const [lights, setLights] = useState('');
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const missing = missingAngles(photos);
  const treadN = tread.trim() === '' ? null : Number(tread);
  const found = issuesOf({ tread_mm: treadN, fluids_ok: fluids, warning_lights: lights, next });

  const upload = async (angle: string, library?: boolean) => {
    setMsg(null);
    const got = await pickPhotos({ camera: !library });
    if (!got.ok) { if (got.message) setMsg({ ok: false, text: got.message }); return; }
    const f = got.files[0]!;
    // taken again: the refused one of this angle leaves the queue
    for (const x of q.refused) if (x.shot === angle) removePhoto(x.id);
    // not `many`: the newer photo of an angle takes the older one's place
    const kept = await queuePhoto({ job: group, seq: 0, shot: angle, fields: { via: 'portal', tag: angle, target: 'checkin_photo', scope: 'checkin', id: bookingId } }, { uri: f.uri, name: f.name, type: f.type });
    if (!kept) setMsg({ ok: false, text: NOT_KEPT });
  };

  const submit = async () => {
    if (pending) return;
    const payload = { op: 'complete', id: visitId, odometer_km: km.trim() === '' ? null : Number(km), damage_found: damage, damage_note: damageNote,
      tread_mm: treadN, fluids_ok: fluids, warning_lights: lights, notes };
    if (q.waiting.length) { finishWhenSent(group, 'checkin', { payload }); setMsg({ ok: true, text: 'This saves by itself when the photos arrive. Keep the app open.' }); return; }
    setPending(true);
    const r = await act<{ issues: string[] }>('ops', 'checkin_do', { ...payload, photos });
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    const n = r.data.issues?.length ?? 0;
    setMsg({ ok: true, text: `Visit saved.${n ? ` A To do is raised for: ${r.data.issues.join('; ')}.` : ' Nothing to look after.'}${damage ? ' The damage is logged for the Admins.' : ''}` });
    forgetGroup(group);
    ctx.reload();
  };

  const yesNo = (name: string, v: boolean | null, set: (b: boolean) => void, yes: string, no: string) => (
    <Row style={{ flexWrap: 'wrap', marginBottom: space.sm }}>
      <Chip label={yes} on={v === true} onPress={() => set(true)} testID={`${name}-yes`} />
      <Chip label={no} on={v === false} onPress={() => set(false)} testID={`${name}-no`} />
    </Row>);
  const why = missing.length ? 'Add the missing photos first.' : !km ? 'Enter the odometer first.' : (damage === null || fluids === null) ? 'Answer the damage and warning-light questions first.' : null;

  return (
    <View testID="checkin-checklist">
      <Text style={[type.label, { marginBottom: space.sm }]}>1. Photos: the four sides and the odometer ({CHECKIN_ANGLES.length - missing.length} of {CHECKIN_ANGLES.length})</Text>
      {CHECKIN_ANGLES.map(([k, l]) => {
        const have = photos.some((x) => x.angle === k);
        return (
          <Card key={k} onPress={() => void upload(k)} label={`${l}: ${have ? 'Added' : 'Not yet'}`} testID={`checkin-photo-${k}`} style={{ marginBottom: space.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={[type.small, { fontWeight: '700' }]}>{l}</Text>
              <Text testID={`checkin-photo-${k}-state`} style={[type.small, { color: have ? color.ink : color.muted }]}>{onWay(k) ? 'Added, sending' : have ? 'Added' : 'Not yet'}</Text>
            </Row>
            <Button label="From your photos" variant="ghost" onPress={() => void upload(k, true)} testID={`checkin-pick-${k}`} />
          </Card>);
      })}
      {q.refused.map((x) => <View key={x.id}><Notice tone="warn">{x.error ?? 'A photo was not accepted.'}</Notice><Button label="Remove it" variant="ghost" onPress={() => removePhoto(x.id)} /></View>)}
      {q.save?.error ? <View><Notice tone="warn">{`The visit is not saved: ${q.save.error}`}</Notice></View> : null}
      <Field label="2. Odometer (km)" keyboardType="number-pad" value={km} onChangeText={(v) => setKm(v.replace(/[^0-9]/g, ''))} testID="checkin-km"
        help={`${currentKm ? `Last reading ${currentKm.toLocaleString('en-CA')} km. ` : ''}Next service: ${serviceWords(next)}.`} />
      <Text style={[type.label, { marginBottom: space.xs }]}>3. Any new damage?</Text>
      {yesNo('checkin-damage', damage, setDamage, 'Yes', 'No new damage')}
      {damage ? <Field label="The damage" multiline maxLength={1000} value={damageNote} onChangeText={setDamageNote} placeholder="Where and what, for example: scratch on the rear bumper, left side" testID="checkin-damage-note" /> : null}
      <Field label="4. Tire tread (mm, the lowest)" keyboardType="decimal-pad" value={tread} onChangeText={(v) => setTread(v.replace(/[^0-9.]/g, ''))} placeholder="For example 6" testID="checkin-tread" />
      <Text style={[type.label, { marginBottom: space.xs }]}>5. Fluids look right (oil, coolant, washer)?</Text>
      {yesNo('checkin-fluids', fluids, setFluids, 'Yes', 'No, to check')}
      <Field label="Warning lights on the dashboard" maxLength={300} value={lights} onChangeText={setLights} placeholder="None" testID="checkin-lights" />
      <Field label="6. Notes (optional)" multiline maxLength={2000} value={notes} onChangeText={setNotes} testID="checkin-notes" />
      {found.length > 0 ? <View testID="checkin-issues"><Notice tone="warn">{`Saving raises a Fleet To do for: ${found.join('; ')}.`}</Notice></View> : null}
      {msg ? <View testID="checkin-msg"><Notice tone={msg.ok ? 'ok' : 'warn'}>{msg.text}</Notice></View> : null}
      <Button label={pending ? 'Saving' : missing.length ? `Add ${missing.length} more photo${missing.length > 1 ? 's' : ''}` : 'Save the visit'} busy={pending}
        disabled={q.save?.kind === 'checkin' && !q.save.error || missing.length > 0 || !km || damage === null || fluids === null} onPress={() => void submit()} testID="checkin-save" />
      {why ? <Small>{why}</Small> : null}
    </View>
  );
};
