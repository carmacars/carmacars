// Mirrors web/src/features/checkins/Checklist.tsx (CheckinChecklist): the check-in visit checklist.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from '../act';
import { color, space, type } from '@/theme';
import { Button, Card, Chip, Field, Notice, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Small } from './parts';
import { CHECKIN_ANGLES, issuesOf, missingAngles, serviceWords, type NextService, type Photo } from './web';
import { pickPhotos, useFleetUpload } from './upload';

interface Props { visitId: string; bookingId: string; currentKm: number | null; next: NextService | null; refresh?: string[] }

export const CheckinChecklist: ClientComp<Props> = ({ p, ctx }) => {
  const { visitId, bookingId, currentKm, next } = p;
  const act = useAct();
  const send = useFleetUpload();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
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

  const upload = async (angle: string) => {
    setMsg(null);
    const got = await pickPhotos({ camera: true });
    if (!got.ok) { if (got.message) setMsg({ ok: false, text: got.message }); return; }
    setUploading(angle);
    const r = await send<{ bucket?: string; path?: string }>('checkin_photo', got.files[0]!, { scope: 'checkin', id: bookingId });
    setUploading(null);
    if (!r.ok || !r.data.path) { setMsg({ ok: false, text: r.ok ? 'The photo could not be uploaded.' : r.message }); return; }
    setPhotos((x) => [...x.filter((y) => y.angle !== angle), { angle, bucket: r.data.bucket ?? 'condition-photos', path: r.data.path! }]);
  };

  const submit = async () => {
    if (pending) return;
    setPending(true);
    const r = await act<{ issues: string[] }>('ops', 'checkin_do', {
      op: 'complete', id: visitId, photos, odometer_km: km.trim() === '' ? null : Number(km), damage_found: damage, damage_note: damageNote,
      tread_mm: treadN, fluids_ok: fluids, warning_lights: lights, notes });
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    const n = r.data.issues?.length ?? 0;
    setMsg({ ok: true, text: `Visit saved.${n ? ` A To do is raised for: ${r.data.issues.join('; ')}.` : ' Nothing to look after.'}${damage ? ' The damage is logged for the Admins.' : ''}` });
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
              <Text testID={`checkin-photo-${k}-state`} style={[type.small, { color: have ? color.ink : color.muted }]}>{uploading === k ? 'Uploading' : have ? 'Added' : 'Not yet'}</Text>
            </Row>
          </Card>);
      })}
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
        disabled={!!uploading || missing.length > 0 || !km || damage === null || fluids === null} onPress={() => void submit()} testID="checkin-save" />
      {why ? <Small>{why}</Small> : null}
    </View>
  );
};
