// Mirrors web/src/features/listing/ShowroomPlates.tsx
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useAct } from '../act';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Appear, Busy, Button, Small } from '@/ui/kit';
import { MsgNotice, Pick, fileOf, pickPhoto, usePhotoUrl, useStaff, useStaffRead, type Msg } from './_ui';

// Release 47 (2900): the showroom background plates of the generated listing views (Settings > Program, Admin). One empty
// showroom per angle family: front, side, rear. Made once by Gemini; an Admin can replace them with a real photo of a showroom.
type Family = 'front' | 'side' | 'rear';
type Plate = { scene?: string; family: Family; path: string; source: 'gemini' | 'admin'; made_at: string; issues?: string[] | null };
type PlatesData = { plates: Plate[]; scene?: string; fleet_scene?: string; scenes?: Array<{ code: string; label: string }> };
const FAMILY_LABEL: Record<Family, string> = { front: 'Front three-quarter and front', side: 'Side profile', rear: 'Rear three-quarter and rear' };

export const ShowroomPlates: ClientComp = () => {
  const staff = useStaff();
  const act = useAct();
  const url = usePhotoUrl();
  const { d: data, reload } = useStaffRead<PlatesData>('photo_r48_plates');
  const [scene, setScene] = useState('');
  const [family, setFamily] = useState('all');
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => { if (data) setScene((x) => x || data.fleet_scene || 'showroom_dark'); }, [data]);
  if (!data) return <Busy label="Loading the background plates." rows={1} />;
  const cur = scene || data.fleet_scene || 'showroom_dark';
  const plates = data.plates.filter((p) => (p.scene ?? 'showroom_dark') === cur);
  const done = (r: { ok: boolean; message?: string }, text: string) => { setMsg(r.ok ? { ok: true, text } : { ok: false, text: r.message ?? 'Not saved.' }); if (r.ok) reload(); };
  const clear = async (f: Family) => { setPending(true); const r = await staff.doit('photo_r48_plate', { family: f, clear: true, scene }); setPending(false); done(r.ok ? r : { ok: false, message: r.message }, 'Taken off: Gemini makes a new one with the next view.'); };
  const upload = async () => {
    const f = await pickPhoto();
    if (!f) { setMsg({ ok: false, text: 'Choose the photo.' }); return; }
    if ('problem' in f) { setMsg({ ok: false, text: f.problem }); return; }
    setPending(true);
    const r = await act('fn', 'marketing.uploadR48Plate', { family, scene, file: fileOf(f) });
    setPending(false);
    done(r.ok ? r : { ok: false, message: r.message }, 'Background photo uploaded: new views use it.');
  };
  return (
    <View testID="r48-plates" style={{ gap: space.md }}>
      {data.scenes?.length ? <Pick label="Scene" value={cur} testID="r48-plate-scene" options={data.scenes.map((x) => [x.code, `${x.label}${x.code === data.fleet_scene ? ' (every car)' : ''}`] as [string, string])} onChange={setScene} /> : null}
      <Small>The room every generated outside view of a car stands in. Gemini made these once and a second check confirmed each looks like a real photo. A real photo of a showroom works best: upload one (an empty floor in the middle, no people, cars, signs or logos, landscape). New views use it; press <Text style={type.label}>Redo every car</Text> on Listings, Photo standard to make the whole fleet again with it. Inside views use no background.</Small>
      {(['front', 'side', 'rear'] as const).map((f) => { const p = plates.find((x) => x.family === f); return (
        <Appear key={f}><View testID={`r48-plate-${f}`} style={{ gap: space.xs }}>
          {p ? <Image source={{ uri: url(p.path) }} accessibilityLabel={`Background plate: ${FAMILY_LABEL[f].toLowerCase()}`} style={{ width: 180, height: 120 }} contentFit="cover" />
            : <Small>Not made yet: Gemini makes it with the first view of these angles.</Small>}
          <Text style={type.body}><Text style={type.label}>{FAMILY_LABEL[f]}</Text>{p ? ` (${p.source === 'admin' ? 'uploaded' : 'made by Gemini'})` : ''}</Text>
          {p ? <View style={{ alignItems: 'flex-start' }}><Button label="Make a new one" variant="outline" disabled={pending} onPress={() => void clear(f)} /></View> : null}
        </View></Appear>); })}
      <Pick label="For" value={family} testID="r48-plate-family" options={[['all', 'every outside view'], ['front', 'front three-quarter and front'], ['side', 'side profile'], ['rear', 'rear three-quarter and rear']]} onChange={setFamily} />
      <View style={{ alignItems: 'flex-start' }}><Button label="Upload" disabled={pending} testID="r48-plate-upload" hint="A real photo of a showroom" onPress={() => void upload()} /></View>
      <MsgNotice m={msg} />
    </View>
  );
};
