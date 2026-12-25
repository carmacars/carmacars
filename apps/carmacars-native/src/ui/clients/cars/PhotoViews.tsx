import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { color, radius, space } from '@/theme';
import { Button, Wrap } from '@/ui/kit';
import { CarPick } from '../common/car-pick';
import type { ClientComp } from '../types';
import { Msg, Section, Select, useCall, usePhotoUrls, useRun, type Res } from './parts';

// Mirrors web/src/features/listing/PhotoViews.tsx (REQ-144): what each of the car's own photos shows. Choosing a view files the
// photo there and the site's order follows. REQ-1388: an Admin also hides a photo from the site, shows it again, or moves it to another car.
type Views = { photos: Array<{ id: string; path: string; shot: string; public: boolean; hidden: boolean }>; views: Array<{ code: string; label: string }>;
  admin: boolean; cars: Array<{ id: string; label: string }> | null };

export const PhotoViews: ClientComp<{ vehicle: string }> = ({ p: { vehicle }, ctx }) => {
  const { fn } = useCall();
  const { pending, run } = useRun();
  const [d, setD] = useState<Views | null>(null);
  const [res, setRes] = useState<Res>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const read = useCallback(() => fn<Views>('staffRead', { what: 'photo_views', p: { vehicle } }), [fn, vehicle]);
  useEffect(() => { let on = true; void read().then((r) => { if (on && r.ok) setD(r.data); }); return () => { on = false; }; }, [read]);
  const urls = usePhotoUrls((d?.photos ?? []).map((x) => x.path));
  const act = (action: string, p: Record<string, unknown>, done: string) => run(async () => {
    const r = await fn<{ made_again?: boolean }>('staffDo', { action, p });
    if (r.ok) { setMoving(null); setTo(''); const again = await read(); if (again.ok) setD(again.data); ctx.reload(); }
    setRes(r.ok ? { ok: true, text: r.data.made_again ? `${done} It is being made again for that car.` : done } : { ok: false, text: r.message });
  });
  if (!d?.photos.length) return null;
  return (
    <Section title="What each photo shows" testID="photo-views">
      <Msg r={res} />
      {d.photos.map((x, i) => (
        <View key={x.id} style={s.item}>
          {urls[x.path] ? <Image source={{ uri: urls[x.path] }} style={s.img} contentFit="cover" accessibilityLabel={`Photo ${i + 1}`} /> : <View style={s.img} />}
          <View style={{ flex: 1, minWidth: 180 }}>
            <Select label={`${i === 0 ? 'First photo' : `Photo ${i + 1}`}${x.hidden ? ' (hidden)' : x.public ? '' : ' (not on the site)'}`} value={x.shot} disabled={pending}
              options={[...(d.views.some((v) => v.code === x.shot) ? [] : [[x.shot, x.shot.replace(/_/g, ' ')] as const]), ...d.views.map((v) => [v.code, v.label] as const)]}
              onChange={(v) => { if (v !== x.shot) act('photo_view_set', { photo: x.id, shot: v }, 'Saved. The photos are in their new order.'); }} />
            {d.admin ? <Wrap>
              <Button label={x.hidden ? 'Show on the site' : 'Hide from the site'} variant="outline" size="sm" disabled={pending} testID={`photo-hide-${i}`}
                onPress={() => act('photo_hide', { photo: x.id, hidden: !x.hidden }, x.hidden ? 'Shown again.' : 'Hidden from the site. The photo is kept.')} />
              <Button label="Move to another car" variant="outline" size="sm" disabled={pending} testID={`photo-move-${i}`} onPress={() => { setTo(''); setMoving(moving === x.id ? null : x.id); }} />
            </Wrap> : null}
            {moving === x.id ? <>
              <CarPick label="The car it belongs to" value={to} onChange={setTo} options={(d.cars ?? []).map((c) => [c.id, c.label] as const)} disabled={pending} testID="photo-move-car" />
              <Button label="Move the photo" size="sm" disabled={pending || !to} testID="photo-move-yes" onPress={() => act('photo_move', { photo: x.id, vehicle: to }, 'Moved.')} />
            </> : null}
          </View>
        </View>))}
    </Section>
  );
};

const s = StyleSheet.create({
  item: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingVertical: space.sm },
  img: { width: 112, height: 75, borderRadius: radius.sm, backgroundColor: color.line }
});
