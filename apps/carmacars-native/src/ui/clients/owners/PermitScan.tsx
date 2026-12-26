// Mirrors web/src/features/vehicles/PermitScan.tsx (PermitScan).
import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Button, Row, Small } from '@/ui/kit';
import { color, radius, space, type } from '@/theme';
import { permitScore, type PermitRead } from './_web';
import { Sheet, standardPhoto, useAct, type PickedFile } from './lib';

// Read the ownership permit from a photo, through the website's own permit read (the photo is read by the vision model and
// checked), and hand the details to the form, which fills its fields; the person reviews each one before saving.
const LABEL: Array<[keyof PermitRead['checks'], string]> = [['plate', 'Plate'], ['vin', 'VIN'], ['year', 'Year'], ['make', 'Make'], ['model', 'Model code'],
  ['body', 'Body'], ['colour', 'Colour'], ['permit_number', 'Permit number'], ['sticker_expires_on', 'Plate sticker expires']];
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
function shown(r: PermitRead, k: keyof PermitRead['checks']): string | null {
  switch (k) {
    case 'colour': return r.colour ? `${r.colour}${r.colour_printed && r.colour_printed.toLowerCase() !== r.colour.toLowerCase() ? ` (${r.colour_printed})` : ''}` : r.colour_printed;
    case 'body': return r.body ? `${r.body}${r.body_words ? `, ${r.body_words}` : ''}` : null;
    case 'sticker_expires_on': return r.sticker_expires_on ? fmtDate(r.sticker_expires_on) : null;
    case 'year': return r.year ? String(r.year) : null;
    default: return (r[k] as string | null) ?? null;
  }
}
const STATE: Record<string, string> = { ok: 'Checked', check: 'Check this', missing: 'Type it' };

export function PermitScan({ onRead, prefix = 'permit', note }: { onRead: (r: PermitRead, photo: PickedFile) => void; prefix?: string; note?: string }) {
  const act = useAct<{ read?: PermitRead }>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [read, setRead] = useState<PermitRead | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const go = async (camera: boolean) => {
    setErr(null);
    try {
      const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { setErr("CarmaCars cannot use the photos. Allow it in the phone's Settings, then try again."); return; }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
      const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const a = r.canceled ? null : r.assets[0];
      if (!a) return;
      setBusy(true);
      const photo: PickedFile = await standardPhoto(a.uri, a.width, a.height, 'ownership-permit.jpg');
      setPreview(`data:image/jpeg;base64,${photo.b64}`);
      const res = await act.fn('permitRead', { file: photo });
      const got = res.ok ? (res.data as { read?: PermitRead }).read : undefined;
      if (!res.ok || !got) { setErr(res.ok ? 'The permit could not be read. Type the details from the permit.' : res.message || 'The permit could not be read. Type the details from the permit.'); return; }
      setRead(got);
      onRead(got, photo);
    } catch { setErr('No connection. Try again, or type the details from the permit.'); } finally { setBusy(false); }
  };

  const score = read ? permitScore(read) : null;
  return (
    <Sheet testID={`${prefix}-scan`}>
      <Text style={type.label}>{read ? 'Read from the permit' : 'Fill this from the ownership permit'}</Text>
      <Small>{busy ? 'Reading the permit. This takes a few seconds.'
        : read ? `${score!.ok} of ${score!.of} details read and checked. Check each one against the permit before saving.`
        : note ?? 'Take a photo of the vehicle portion of the Ontario permit, flat and in good light. The plate, VIN, year, make, model, colour, body, permit number and sticker expiry fill in for you to check.'}</Small>
      <Row style={{ flexWrap: 'wrap', marginTop: space.sm }}>
        <Button label={busy ? 'Reading' : read ? 'Take another photo' : 'Take a photo'} busy={busy} disabled={busy} onPress={() => void go(true)} testID={`${prefix}-scan-camera`} />
        <Button variant="outline" label="Choose a photo" disabled={busy} onPress={() => void go(false)} testID={`${prefix}-scan-choose`} />
      </Row>
      {err ? <Text accessibilityRole="alert" testID={`${prefix}-scan-error`} style={{ color: color.red }}>{err}</Text> : null}
      {read ? <View testID={`${prefix}-scan-result`} style={{ gap: space.xs }}>
        {preview ? <Image source={{ uri: preview }} accessibilityLabel="The permit photo read" style={{ width: '100%', height: 160, borderRadius: radius.sm }} resizeMode="contain" /> : null}
        {LABEL.map(([k, l]) => {
          const v = shown(read, k);
          const st = read.checks[k];
          return (
            <View key={k} testID={`${prefix}-scan-${k}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
              <Small style={{ flex: 1 }}>{l}</Small>
              <Text style={[type.small, { flex: 2, color: color.ink }]}>{v ?? 'Not read'}</Text>
              <Text style={[type.small, { color: st === 'ok' ? color.body : color.red }]}>{STATE[st]}</Text>
            </View>);
        })}
        {read.problems.length > 0 ? <View testID={`${prefix}-scan-problems`}>{read.problems.map((p) => <Small key={p} style={{ color: color.red }}>{p}</Small>)}</View> : null}
      </View> : null}
    </Sheet>
  );
}
