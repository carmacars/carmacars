import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { color, radius, space, type } from '@/theme';
import { Badge, Button, Row, Wrap } from '@/ui/kit';
import type { ClientComp } from '../types';
import { StudioMove } from './PhotoTools';
import { Line, Msg, Section, Select, useCall, usePhotoUrls, useRun, type Res } from './parts';

// Mirrors web/src/features/listing/StudioSet.tsx: a car's studio set, one block per standard angle: the view Gemini made and
// the car's own photos of that angle. Make one again, take a made view off the site or put it back, and choose the scene.
type Angle = { shot: string; label: string;
  generated: { id: string; path: string | null; state: string | null; public: boolean; why: string | null; reasons: string[] | null; tries: number | null; waiting: string | null; scene: string | null; hidden: boolean } | null;
  originals: Array<{ id: string; path: string | null; public: boolean; ai: boolean }> };
type Data = { vehicle: string; name: string; spec: string; scene: string; own_scene: string | null; fleet_scene: string;
  scenes: Array<{ code: string; label: string }>; studio_cover: boolean; angles: Angle[] };

/** The state of one made view in a few words (the website's stateWords). */
function stateWords(g: Angle['generated']): string {
  if (!g) return 'Not made yet';
  if (g.hidden) return 'Taken off the site';
  if (g.state === 'flagged') return 'Refused three times: not on the site';
  if (g.waiting === 'retry') return 'Waiting to try again';
  if (g.state === 'queued' || g.state === 'redo') return g.path ? 'On the site, a new version is being made' : 'Being made';
  return g.public ? 'On the site' : 'Made';
}

export const StudioSet: ClientComp<{ vehicle: string }> = ({ p: { vehicle } }) => {
  const { fn } = useCall();
  const [d, setD] = useState<Data | null>(null);
  const [msg, setMsg] = useState<Res>(null);
  const { pending, run } = useRun();
  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let on = true;
    void fn<Data>('staffRead', { what: 'photo_r48_set', p: { vehicle } }).then((r) => { if (on && r.ok) setD(r.data); });
    return () => { on = false; };
  }, [vehicle, tick, fn]);
  const urls = usePhotoUrls((d?.angles ?? []).flatMap((a) => [a.generated?.path, ...a.originals.slice(0, 3).map((o) => o.path)]));
  if (!d) return null;
  const act = (p: Record<string, unknown>, text: string) => run(async () => {
    const r = await fn('staffDo', { action: 'photo_r48_angle', p: { vehicle, ...p } });
    setMsg(r.ok ? { ok: true, text } : { ok: false, text: r.message }); if (r.ok) load();
  });
  const sceneLabel = (c: string) => d.scenes.find((x) => x.code === c)?.label ?? c.replace(/_/g, ' ');
  return (
    <Section title="Studio photos" testID="studio-set">
      <Line muted>Gemini makes every standard view of this car in the same angle and scene as every other car, from the car&apos;s own photos. {d.studio_cover
        ? 'The site shows only these views now, the same on the home page, the cards and the car page.'
        : "Until the first view is made, the site shows the car's own photos."}</Line>
      <Select label="Scene" value={d.own_scene ?? ''} none={`Same as every car (${sceneLabel(d.fleet_scene)})`} options={d.scenes.map((x) => [x.code, x.label] as const)} disabled={pending} testID="studio-scene"
        onChange={(v) => run(async () => {
          const r = await fn<{ queued: number }>('staffDo', { action: 'photo_r48_scene', p: { vehicle, scene: v || null } });
          setMsg(r.ok ? { ok: true, text: `Scene saved: ${r.data.queued} outside view${r.data.queued === 1 ? ' is' : 's are'} being made again. The views on the site stay until the new ones pass.` } : { ok: false, text: r.message });
          if (r.ok) load();
        })} />
      <Msg r={msg} />
      <View testID="studio-angles">
        {d.angles.map((a) => { const g = a.generated; return (
          <View key={a.shot} style={s.angle} testID={`studio-angle-${a.shot}`}>
            <Text style={type.label}>{a.label}</Text>
            <Text style={[type.small, { marginTop: space.xs }]}>Made by Gemini (AI)</Text>
            {g?.path && urls[g.path] ? <Image source={{ uri: urls[g.path]! }} style={s.made} contentFit="cover" accessibilityLabel={`${a.label}, made by Gemini`} /> : null}
            <Row style={{ flexWrap: 'wrap' }}><Badge tone="muted" label="AI" /><Text style={[type.small, { flexShrink: 1 }]}>{stateWords(g)}</Text></Row>
            {g?.state === 'flagged' && (g.reasons?.length || g.why) ? <Line muted>{(g.reasons ?? []).join(', ').replace(/_/g, ' ') || g.why}</Line> : null}
            <Text style={[type.small, { marginTop: space.sm }]}>The car&apos;s own photos</Text>
            {a.originals.length ? <Wrap>{a.originals.slice(0, 3).map((o) => (o.path && urls[o.path]
              ? <Image key={o.id} source={{ uri: urls[o.path]! }} style={s.own} contentFit="cover" accessibilityLabel={`${a.label}, the car's own photo`} />
              : <Text key={o.id} style={[type.small, { color: color.muted }]}>Not processed</Text>))}</Wrap>
              : <Line muted>None: made from the car&apos;s other photos</Line>}
            <Row style={{ flexWrap: 'wrap', marginTop: space.sm }}>
              <Button label="Make again" variant="outline" disabled={pending} testID={`studio-redo-${a.shot}`} hint={a.label} onPress={() => act({ shot: a.shot, action: 'redo' }, `${a.label}: being made again.`)} />
              {g?.path ? <StudioMove photo={g.id} label={a.label} onDone={(text, ok) => { setMsg({ ok, text }); if (ok) load(); }} /> : null}
              {g?.path && !g.hidden && g.public ? <Button label="Take off the site" variant="outline" disabled={pending} testID={`studio-hide-${a.shot}`} hint={a.label} onPress={() => act({ shot: a.shot, action: 'hide' }, `${a.label}: taken off the site.`)} /> : null}
              {g?.path && (g.hidden || !g.public) ? <Button label="Put on the site" variant="outline" disabled={pending} testID={`studio-show-${a.shot}`} hint={a.label} onPress={() => act({ shot: a.shot, action: 'show' }, `${a.label}: on the site.`)} /> : null}
            </Row>
          </View>); })}
      </View>
    </Section>
  );
};

const s = StyleSheet.create({
  angle: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingTop: space.md, marginTop: space.md },
  made: { width: '100%', aspectRatio: 3 / 2, borderRadius: radius.sm, marginVertical: space.xs },
  own: { width: 110, height: 73, borderRadius: radius.sm }
});
