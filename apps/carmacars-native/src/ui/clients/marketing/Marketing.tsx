// Mirrors web/src/features/listing/Marketing.tsx (SceneReferences)
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from '../act';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Appear, Badge, Button, Card, P, Row, Small, Wrap } from '@/ui/kit';
import { MsgNotice, fileOf, pickPhoto, useStaff, useStaffRead, type Msg } from './_ui';

// Release 35, part S2 (1053): Settings > Program: each scene's photo of the real place (Choose the reference photo).
type RefScene = { code: string; label: string; made: string; needs_reference: boolean; reference: { photo?: string; path?: string } | null; ready: boolean; auto?: boolean; auto_photo?: string | null };
type Photo = { id: string; vehicle: string; owner: string; shareholder: boolean; shot: string };
type Refs = { scenes: RefScene[]; photos: Photo[] };

/** Settings > Program: each scene, and the photo of the real place a scene is made in (the shareholders' cars first). */
export const SceneReferences: ClientComp = () => {
  const staff = useStaff();
  const act = useAct();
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
    const r = await act('fn', 'marketing.uploadSceneReference', { code, file: fileOf(f) });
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
              <View testID="scene-photos" style={{ gap: space.xs }}>{d.photos.map((p) => (
                <Button key={p.id} variant="outline" disabled={pending} testID="scene-photo" label={`${p.vehicle}${p.owner ? `, ${p.owner}` : ''}: ${p.shot.replace(/_/g, ' ')}`}
                  onPress={() => void run({ code: s.code, photo: p.id }, `${s.label}: reference photo chosen.`)} />))}</View>
              <Row><Button label="Upload a photo of the place" disabled={pending} onPress={() => void upload(s.code, s.label)} /></Row>
            </View>) : null}
        </Card></Appear>))}
      <MsgNotice m={msg} />
    </View>
  );
};
