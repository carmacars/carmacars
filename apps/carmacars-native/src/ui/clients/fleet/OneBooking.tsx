// Mirrors web/src/features/old-photos/OneBooking.tsx: add old photos to one booking.
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { color, radius, space, type } from '@/theme';
import { Card, H3 } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Small } from './parts';
import { pickPhotos } from './upload';
import { NOT_KEPT } from '@/photo-queue';
import { UploadList, useUploads, type Kind } from './useUploads';

export const OneBooking: ClientComp<{ booking: string; kinds: Kind[]; counts: Record<Kind, number> }> = ({ p }) => {
  const { booking, kinds, counts } = p;
  const [kind, setKind] = useState<Kind | null>(kinds.length === 1 ? kinds[0]! : null);
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const up = useUploads(() => setErr(NOT_KEPT));
  const pick = async () => {
    if (!kind) return;
    setErr(null); setReading(true);
    const r = await pickPhotos({ many: true });
    setReading(false);
    if (!r.ok) { if (r.message) setErr(r.message); return; }
    up.add(r.files.map((file) => ({ file, at: file.takenAt ? new Date(file.takenAt).toISOString() : null })), booking, kind);
  };
  return (
    <View testID="op-one">
      <H3>Which photos are these?</H3>
      <View style={{ flexDirection: 'row', gap: space.sm, marginVertical: space.sm }}>
        {(['pickup', 'return'] as const).map((k) => {
          const off = !kinds.includes(k);
          return (
            <Pressable key={k} testID={`op-kind-${k}`} accessibilityRole="button" accessibilityState={{ selected: kind === k, disabled: off }} disabled={off} onPress={() => setKind(k)}
              style={{ flex: 1, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: kind === k ? color.black : color.line, backgroundColor: kind === k ? color.field : color.white, opacity: off ? 0.45 : 1 }}>
              <Text style={[type.body, { fontWeight: '700' }]}>{k === 'pickup' ? 'Check-in' : 'Check-out'}</Text>
              <Small>{off ? (k === 'return' ? 'Not back yet' : 'Too long ago') : `${counts[k]} photo${counts[k] === 1 ? '' : 's'} on it now`}</Small>
            </Pressable>);
        })}
      </View>
      <Card testID="op-pick" onPress={kind && !reading ? () => void pick() : undefined} label="Choose photos" style={{ opacity: kind ? 1 : 0.6, marginBottom: space.md }}>
        <Text style={[type.body, { fontWeight: '700' }]}>{reading ? 'Reading the photos' : kind ? `Choose ${kind === 'pickup' ? 'check-in' : 'check-out'} photos` : 'Choose the check-in or the check-out first'}</Text>
        <Small>Pick as many as you have from the camera roll. HEIC is fine. The time each was taken is kept.</Small>
      </Card>
      {err ? <Small style={{ color: color.red }}>{err}</Small> : null}
      <UploadList {...up} />
    </View>
  );
};
