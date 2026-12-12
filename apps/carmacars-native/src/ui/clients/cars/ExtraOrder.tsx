import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { color, radius, space, type } from '@/theme';
import { Button, Row } from '@/ui/kit';
import { moveItem } from '@/shared';
import type { ClientComp } from '../types';
import { Line, Msg, usePhotoUrls, useCall, useRun, type Res } from './parts';

// Mirrors web/src/features/listing/ExtraOrder.tsx: the extra photos ("More outside photos" and "Other detail") come after the
// standard shots on the car's page, in the order set here. On the phone the order is set with Earlier and Later (no drag).
type P = { id: string; processed_path: string | null; original_path: string | null; original_url?: string | null; shot_label: string | null; shot_type: string; alt_text: string | null };

export const ExtraOrder: ClientComp<{ vehicle: string; photos: P[] }> = ({ p: { vehicle, photos }, ctx }) => {
  const { fn } = useCall();
  const [order, setOrder] = useState(photos.map((x) => x.id));
  const { pending, run } = useRun();
  const [res, setRes] = useState<Res>(null);
  const urls = usePhotoUrls(photos.map((x) => (x.processed_path && x.processed_path !== x.original_path ? x.processed_path : null)));
  const byId = new Map(photos.map((x) => [x.id, x]));
  const ids = order.filter((id) => byId.has(id)).concat(photos.map((x) => x.id).filter((id) => !order.includes(id)));
  const changed = ids.join() !== photos.map((x) => x.id).join();
  const step = (id: string, by: number) => setOrder(() => { const from = ids.indexOf(id); return moveItem(ids, from, from + by); });
  const save = () => run(async () => {
    const r = await fn('staffDo', { action: 'listing_photos_order', p: { vehicle, order: ids } });
    setRes(r.ok ? { ok: true, text: 'Order saved. The car page shows the extra photos in this order after the standard shots.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  });
  if (photos.length < 2) return null;
  return (
    <View testID="extra-order" style={{ marginTop: space.md }}>
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.xs }]}>Extra photos, in their order on the car page</Text>
      <Line muted>They come after the standard shots. Use Earlier and Later.</Line>
      {ids.map((id, n) => { const x = byId.get(id)!; const src = x.processed_path && x.processed_path !== x.original_path ? urls[x.processed_path] : x.original_url ?? null; return (
        <View key={id} style={s.item}>
          {src ? <Image source={{ uri: src }} style={s.img} contentFit="cover" accessibilityLabel={x.alt_text ?? x.shot_label ?? x.shot_type} /> : <Text style={[type.small, { color: color.muted }]}>no file</Text>}
          <Text style={[type.small, { flex: 1, color: color.ink }]}>{n + 1}. {x.shot_label ?? x.shot_type}</Text>
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Earlier" variant="outline" hint={`photo ${n + 1}`} disabled={n === 0} onPress={() => step(id, -1)} />
            <Button label="Later" variant="ghost" hint={`photo ${n + 1}`} disabled={n === ids.length - 1} onPress={() => step(id, 1)} />
          </Row>
        </View>); })}
      <Button label={pending ? 'Saving' : 'Save the order'} busy={pending} disabled={pending || !changed} hint={!changed ? 'Move a photo to a new place first' : undefined} onPress={save} testID="extra-order-save" />
      <Msg r={res} />
    </View>
  );
};

const s = StyleSheet.create({
  item: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingVertical: space.sm },
  img: { width: 96, height: 64, borderRadius: radius.sm }
});
