import { useState } from 'react';
import { View } from 'react-native';
import { space } from '@/theme';
import { Button, Field, Notice, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import { HandoverOneScreen } from '../booking/handover';
import { Radios, Select, useCall } from '../booking/parts';

// The field portal's Camera tab (web features/field-portal/CameraTab.tsx, REQ-953; REQ-1131: every website feature in the
// app). Choose the booking (today's, or type another number) and whether the photos are for the check-in or the check-out;
// then the phone's camera takes the photos straight into that booking's handover (they are saved to the booking, never to
// the phone's camera roll) and Save finishes it. The website keeps a live viewfinder in the page; the app uses the phone's
// own camera, which stays one tap away for each photo.
type Target = { id: string; number: string; label: string };

export const CameraTab: ClientComp<{ bookings: Target[] }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const list = p.bookings ?? [];
  const [target, setTarget] = useState<Target | null>(list[0] ?? null);
  const [other, setOther] = useState('');
  const [kind, setKind] = useState<'pickup' | 'return'>('pickup');
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const useOther = async () => {
    const n = other.trim().toUpperCase();
    if (!n) return;
    const r = (await fn('todo.handoverBookingId', { number: n })) as { ok: boolean; data?: { id: string }; message?: string };
    if (!r.ok || !r.data) { setNote(r.message ?? 'That booking could not be found.'); return; }
    setTarget({ id: r.data.id, number: n, label: n }); setNote(null);
  };
  const options: Array<[string, string]> = [...(target && !list.some((b) => b.id === target.id) ? [[target.id, target.label] as [string, string]] : []), ...list.map((b) => [b.id, b.label] as [string, string])];
  if (open && target) return (
    <View testID="camera-finish" style={{ gap: space.sm }}>
      <Button label="Choose another booking" variant="outline" onPress={() => setOpen(false)} testID="cam-back" />
      <HandoverOneScreen p={{ booking: target.id, number: target.number, kind, who: 'staff' }} ctx={ctx} />
    </View>
  );
  return (
    <View testID="camera-tab" style={{ gap: space.md }}>
      {options.length ? <Select label="Booking" value={target?.id ?? ''} options={options} onChange={(id) => setTarget(list.find((b) => b.id === id) ?? target)} testID="cam-booking" />
        : <Notice>None on your list today: type a booking number below.</Notice>}
      <Row style={{ gap: space.sm, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}><Field label="Another booking number" placeholder="CC-10001" autoCapitalize="characters" value={other} onChangeText={setOther} testID="cam-other" /></View>
        <Button label="Use it" variant="outline" onPress={() => void useOther()} testID="cam-use" />
      </Row>
      <Radios label="Photos are for" value={kind} onChange={setKind} options={[['pickup', 'Check-in (pickup)'], ['return', 'Check-out (return)']]} testID="cam-kind" />
      {note ? <Notice tone="bad">{note}</Notice> : null}
      <Button label="Open the camera" disabled={!target} onPress={() => setOpen(true)} testID="cam-open" />
    </View>
  );
};
