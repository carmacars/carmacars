import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { ANGLES, angleLabel } from '@/shared';
import { API_URL } from '@/native';
import { color, radius, space } from '@/theme';
import { Button, Field, Notice, Wrap } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Radios, Said, Select, Small, useCall, useRun, type Msg } from '../booking/parts';

// The Unsorted tray (web features/field-portal/FieldTray.tsx, REQ-953): photos taken with no booking chosen. Tap some, choose
// the booking and the stage, and they are on that booking.
type Row = { id: string; url: string; taken: string; by: string | null; angle: string | null };
const src = (u: string) => (u.startsWith('/') ? `${API_URL}${u}` : u);

export const FieldTray: ClientComp<{ tray: { total: number; rows: Row[] }; bookings: Array<{ number: string; label: string }> }> = ({ p: { tray, bookings }, ctx }) => {
  const { fn } = useCall();
  const [picked, setPicked] = useState<string[]>([]);
  const [booking, setBooking] = useState('');
  const [typed, setTyped] = useState('');
  const [kind, setKind] = useState<'pickup' | 'return'>('pickup');
  const [angle, setAngle] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const chosen = picked.filter((id) => tray.rows.some((r) => r.id === id));
  const number = (typed.trim() || booking).toUpperCase();
  const assign = () => run(async () => {
    setMsg(null);
    const r = await fn<{ done: number; on_report: boolean }>('sfield.trayAssign', { ids: chosen, booking: number, kind, angle });
    setMsg(r.ok ? { ok: true, text: `${r.data.done} on ${number}, ${kind === 'pickup' ? 'check-in' : 'check-out'}${r.data.on_report ? '.' : ': added when it is saved.'}` } : { ok: false, text: r.message });
    if (r.ok) { setPicked([]); setTyped(''); setAngle(''); }
    ctx.reload();
  });
  if (!tray.rows.length) return <View testID="field-tray"><Said m={msg} /><Notice>No unsorted photos.</Notice></View>;
  return (
    <View testID="field-tray" style={{ gap: space.md }}>
      <Said m={msg} />
      <Wrap>{tray.rows.map((r) => {
        const on = chosen.includes(r.id);
        const label = `${r.angle ? `${angleLabel(r.angle)}, ` : ''}${r.taken}${r.by ? `, ${r.by}` : ''}`;
        return (
          <Pressable key={r.id} testID="tray-photo" accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={() => setPicked(on ? chosen.filter((x) => x !== r.id) : [...chosen, r.id])} style={{ width: '47%' }}>
            <Image source={{ uri: src(r.url) }} contentFit="cover" style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.sm, backgroundColor: color.field, borderWidth: 3, borderColor: on ? color.red : color.field }} />
            <Small>{label}</Small>
          </Pressable>);
      })}</Wrap>
      {tray.total > tray.rows.length ? <Small>The oldest {tray.rows.length} of {tray.total}.</Small> : null}
      {bookings.length ? <Select label="Booking" value={booking} options={[['', 'Choose'], ...bookings.map((b) => [b.number, b.label] as [string, string])]} onChange={setBooking} testID="tray-booking" /> : null}
      <Field label={bookings.length ? 'Or its number' : 'Booking number'} placeholder="CC-10001" autoCapitalize="characters" value={typed} onChangeText={setTyped} testID="tray-number" />
      <Radios label="Stage" value={kind} onChange={setKind} options={[['pickup', 'Check-in'], ['return', 'Check-out']]} testID="tray-kind" />
      <Select label="What they show (optional)" value={angle} options={[['', 'Leave as tagged'], ...ANGLES.map(([k, l]) => [k, l] as [string, string])]} onChange={setAngle} testID="tray-angle" />
      <Button label={chosen.length ? `Put ${chosen.length} on the booking` : 'Tap the photos to assign'} busy={pending} disabled={!chosen.length || !number} hint={!chosen.length ? 'Tap the photos first' : !number ? 'Choose the booking first' : undefined} onPress={assign} testID="tray-assign" />
    </View>
  );
};
