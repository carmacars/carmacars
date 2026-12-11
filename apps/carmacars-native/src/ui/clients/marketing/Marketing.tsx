// Mirrors web/src/features/listing/Marketing.tsx (SceneReferences)
import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { color, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Appear, Badge, Button, Card, Check, H3, P, Row, Small, Wrap } from '@/ui/kit';
import { MsgNotice, Muted, Pick, pickPhoto, shareFile, useFetchFile, usePhotoUrl, useSend, useStaff, useStaffRead, type Msg } from './_ui';

// Release 35, part S2 (1053): Settings > Program: each scene's photo of the real place (Choose the reference photo).
type RefScene = { code: string; label: string; made: string; needs_reference: boolean; reference: { photo?: string; path?: string } | null; ready: boolean; auto?: boolean; auto_photo?: string | null };
type Photo = { id: string; vehicle: string; owner: string; shareholder: boolean; shot: string };
type Refs = { scenes: RefScene[]; photos: Photo[] };

/** A photo as taken, through the same code as the website's /api/listing/cutout?part=original (the step marketing.cutoutOriginal). */
function OriginalThumb({ photo, label, disabled, onPress }: { photo: string; label: string; disabled: boolean; onPress: () => void }) {
  const fetchFile = useFetchFile();
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => { let on = true; void fetchFile('marketing.cutoutOriginal', { photo }, `cutout-${photo}.jpg`).then((r) => { if (on && 'uri' in r) setUri(r.uri); }); return () => { on = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [photo]);
  return (
    <Pressable testID="scene-photo" accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}>
      <View style={{ width: 160, height: 107, borderRadius: radius.sm, backgroundColor: color.track, overflow: 'hidden' }}>{uri ? <Image source={{ uri }} style={{ width: 160, height: 107 }} contentFit="cover" /> : null}</View>
    </Pressable>
  );
}

/** Settings > Program: each scene, and the photo of the real place a scene is made in (the shareholders' cars first). */
export const SceneReferences: ClientComp = () => {
  const staff = useStaff();
  const send = useSend();
  const { d, reload } = useStaffRead<Refs>('marketing_scene_refs');
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);
  if (!d) return null;
  const done = (r: { ok: boolean; message?: string }, text: string) => { setMsg(r.ok ? { ok: true, text } : { ok: false, text: r.message ?? 'Not saved.' }); if (r.ok) { setOpen(null); reload(); } };
  const run = async (args: Record<string, unknown>, text: string) => { setPending(true); const r = await staff.doit('marketing_scene_reference', args); setPending(false); done(r.ok ? r : { ok: false, message: r.message }, text); };
  const upload = async (code: string, label: string) => {
    const f = await pickPhoto();
    if (!f) { setMsg({ ok: false, text: 'Choose the photo.' }); return; }
    if ('problem' in f) { setMsg({ ok: false, text: f.problem }); return; }
    setPending(true);
    const r = await send('marketing.uploadSceneReference', { code }, { file: f });
    setPending(false);
    done(r.ok ? r : { ok: false, message: r.message }, `${label}: reference photo uploaded.`);
  };
  return (
    <View testID="scene-refs" style={{ gap: space.md }}>
      <P>The scenes staff choose from for marketing photos (Marketplace and social). Their words are in <Text style={type.label}>Marketing scenes</Text> below. A scene can be made in a real place: choose a photo of it, and the image model puts the car in that same place.</P>
      {d.scenes.map((s) => (
        <Appear key={s.code}><Card testID={`scene-${s.code}`}>
          <Text style={type.h3}>{s.label}</Text>
          <Small>{s.made === 'local' ? 'made by the site when the image model is not there' : 'needs the image model'}</Small>
          {s.auto ? <View testID="scene-auto-ref"><Small>Reference photo picked by itself: the widest outside photo of the shareholders&apos; own cars, as taken. Change it if it is not the place.</Small></View>
            : s.ready ? <Small>Reference photo chosen.</Small>
            : s.needs_reference ? <View testID="scene-needs-ref"><Badge label="Choose the reference photo: this scene is not used until you do" tone="red" /></View> : null}
          <Wrap style={{ marginTop: space.sm }}>
            <Button label={s.ready ? 'Change the reference photo' : 'Choose the reference photo'} variant="outline" testID={`scene-pick-${s.code}`} onPress={() => setOpen(open === s.code ? null : s.code)} />
            {s.reference ? <Button label="Take it off" variant="outline" disabled={pending} onPress={() => void run({ code: s.code, clear: true }, 'Reference taken off.')} /> : null}
          </Wrap>
          {open === s.code ? (
            <View style={{ marginTop: space.md, gap: space.sm }}>
              <Small>Pick a photo of the place (the shareholders&apos; cars first), or upload one.</Small>
              <View testID="scene-photos" style={{ gap: space.sm }}>{d.photos.map((p) => (
                <View key={p.id} style={{ gap: space.xs }}>
                  <OriginalThumb photo={p.id} label={`${p.vehicle}, ${p.shot.replace(/_/g, ' ')}`} disabled={pending} onPress={() => void run({ code: s.code, photo: p.id }, `${s.label}: reference photo chosen.`)} />
                  <Small>{p.vehicle}{p.owner ? `, ${p.owner}` : ''}</Small>
                </View>))}</View>
              <Row><Button label="Upload a photo of the place" disabled={pending} onPress={() => void upload(s.code, s.label)} /></Row>
            </View>) : null}
        </Card></Appear>))}
      <MsgNotice m={msg} />
    </View>
  );
};

// Release 35, part S2 (1053): marketing copies of a car's outside photos in a chosen scene, for Marketplace and social posts.
type Scene = { code: string; label: string; made: 'local' | 'photo' };
type Copy = { id: string; scene: string; status: 'queued' | 'made' | 'needs_gemini' | 'failed'; path: string | null; provider: string | null; note: string | null; shot: string; lifestyle?: string | null; ai_generated?: boolean };
type MSet = { set: string | null; scenes: Scene[]; photos: Copy[]; studio?: boolean };
const POSE: Record<string, string> = { beside: 'beside the car', door: 'at the open door', driver: 'in the driver\'s seat', walking: 'walking past' };
const STATUS: Record<Copy['status'], string> = { queued: 'Being made', made: 'Made', needs_gemini: 'Waiting for the Gemini studio', failed: 'Failed' };

/** Listing review: the marketing set of a car. Reached from the Admin listing page (its native counterpart draws this). */
export const MarketingPhotos: ClientComp<{ vehicle: string }> = ({ p }) => {
  const staff = useStaff();
  const fetchFile = useFetchFile();
  const url = usePhotoUrl();
  const { d: data, reload } = useStaffRead<MSet>('marketing_photos', { vehicle: p.vehicle });
  const [scene, setScene] = useState('mix');
  const [life, setLife] = useState('2');
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);
  const busy = data?.photos.some((x) => x.status === 'queued') ?? false;
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 8000); return () => clearInterval(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [busy]);
  if (!data) return null;
  const label = (c: string) => data.scenes.find((s) => s.code === c)?.label ?? c.replace(/_/g, ' ');
  const made = data.photos.filter((x) => x.status === 'made');
  const picked = made.filter((x) => !off.has(x.id));
  const make = async () => {
    setPending(true);
    const r = await staff.doit<{ queued: number }>('marketing_set', { vehicle: p.vehicle, scene, ...(data.studio ? { lifestyle: Number(life) } : {}) });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: `${r.data.queued} marketing photo${r.data.queued === 1 ? ' is' : 's are'} being made.` } : { ok: false, text: r.message });
    if (r.ok) reload();
  };
  const zip = async () => {
    const pick = picked.length === made.length ? '' : picked.map((x) => x.id).join(',');
    const f = await fetchFile('marketing.marketingZip', { vehicle: p.vehicle, pick }, `carmacars-scenes-${p.vehicle.slice(0, 8)}.zip`);
    if ('problem' in f) { setMsg({ ok: false, text: f.problem }); return; }
    await shareFile(f.uri, 'application/zip');
  };
  return (
    <View testID="marketing-photos" style={{ gap: space.sm }}>
      <H3>Marketing photos</H3>
      <Muted>Copies of the outside photos in another scene, for Marketplace and social posts. The website keeps its own photos.</Muted>
      <Pick label="Scene" value={scene} testID="marketing-scene" onChange={setScene}
        options={[['mix', 'Mix: a different scene on each photo'], ...data.scenes.map((s) => [s.code, `${s.label}${s.made === 'photo' ? ' (image model)' : ''}`] as [string, string])]} />
      {data.studio ? <Pick label="Lifestyle shots" value={life} testID="marketing-lifestyle" onChange={setLife} options={[['0', 'None'], ['1', '1'], ['2', '2'], ['3', '3']]} /> : null}
      <Wrap>
        <Button label={busy ? 'Being made…' : 'Make the marketing set'} disabled={pending || busy} onPress={() => void make()} testID="marketing-make" />
        {picked.length > 0 ? <Button label={`Download (${picked.length}, ZIP)`} variant="outline" onPress={() => void zip()} testID="marketing-zip" /> : null}
      </Wrap>
      <MsgNotice m={msg} />
      {data.photos.length > 0 ? <View testID="marketing-set" style={{ gap: space.md }}>{data.photos.map((x) => (
        <Appear key={x.id}><View testID="marketing-copy" style={{ gap: space.xs }}>
          {x.path ? <Pressable accessibilityRole="link" accessibilityLabel={`${label(x.scene)}, ${x.shot.replace(/_/g, ' ')}`} onPress={() => void Linking.openURL(url(x.path ?? ''))}>
            <Image source={{ uri: url(x.path) }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.sm }} contentFit="cover" /></Pressable> : null}
          <Small><Text style={type.label}>{label(x.scene)}</Text>: {STATUS[x.status]}{x.provider === 'ai' ? ' (image model)' : x.provider === 'local' ? ' (made by the site)' : ''}</Small>
          {x.lifestyle || x.ai_generated ? <Row><Badge label="AI" tone="muted" /><Small>{x.lifestyle ? ` Lifestyle shot: ${POSE[x.lifestyle] ?? x.lifestyle}` : ' Made by Gemini'}</Small></Row> : null}
          {x.status === 'made' ? <Check label="In the ZIP" on={!off.has(x.id)} testID="marketing-pick" onChange={(on) => setOff((o) => { const n = new Set(o); if (on) n.delete(x.id); else n.add(x.id); return n; })} /> : null}
          {x.note && x.status !== 'made' ? <Small>{x.note}</Small> : null}
        </View></Appear>))}</View> : null}
    </View>
  );
};
