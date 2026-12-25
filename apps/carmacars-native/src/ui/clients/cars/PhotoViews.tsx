import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { color, radius, space } from '@/theme';
import type { ClientComp } from '../types';
import { Msg, Section, Select, useCall, usePhotoUrls, useRun, type Res } from './parts';

// Mirrors web/src/features/listing/PhotoViews.tsx (REQ-144): what each of the car's own photos shows. Choosing a view files the
// photo there and the site's order follows.
type Views = { photos: Array<{ id: string; path: string; shot: string; public: boolean }>; views: Array<{ code: string; label: string }> };

export const PhotoViews: ClientComp<{ vehicle: string }> = ({ p: { vehicle }, ctx }) => {
  const { fn } = useCall();
  const { pending, run } = useRun();
  const [d, setD] = useState<Views | null>(null);
  const [res, setRes] = useState<Res>(null);
  const read = useCallback(() => fn<Views>('staffRead', { what: 'photo_views', p: { vehicle } }), [fn, vehicle]);
  useEffect(() => { let on = true; void read().then((r) => { if (on && r.ok) setD(r.data); }); return () => { on = false; }; }, [read]);
  const urls = usePhotoUrls((d?.photos ?? []).map((x) => x.path));
  const set = (photo: string, shot: string) => run(async () => {
    const r = await fn('staffDo', { action: 'photo_view_set', p: { photo, shot } });
    if (r.ok) { const again = await read(); if (again.ok) setD(again.data); ctx.reload(); }
    setRes(r.ok ? { ok: true, text: 'Saved. The photos are in their new order.' } : { ok: false, text: r.message });
  });
  if (!d?.photos.length) return null;
  return (
    <Section title="What each photo shows" testID="photo-views">
      <Msg r={res} />
      {d.photos.map((x, i) => (
        <View key={x.id} style={s.item}>
          {urls[x.path] ? <Image source={{ uri: urls[x.path] }} style={s.img} contentFit="cover" accessibilityLabel={`Photo ${i + 1}`} /> : <View style={s.img} />}
          <View style={{ flex: 1, minWidth: 180 }}>
            <Select label={`${i === 0 ? 'First photo' : `Photo ${i + 1}`}${x.public ? '' : ' (not on the site)'}`} value={x.shot} disabled={pending}
              options={[...(d.views.some((v) => v.code === x.shot) ? [] : [[x.shot, x.shot.replace(/_/g, ' ')] as const]), ...d.views.map((v) => [v.code, v.label] as const)]}
              onChange={(v) => { if (v !== x.shot) set(x.id, v); }} />
          </View>
        </View>))}
    </Section>
  );
};

const s = StyleSheet.create({
  item: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingVertical: space.sm },
  img: { width: 112, height: 75, borderRadius: radius.sm, backgroundColor: color.line }
});
