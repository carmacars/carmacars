import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ANGLES, angleLabel } from '@/shared';
import { photoProblem, takePhoto } from '@/native';
import { space } from '@/theme';
import { Button, Field, Notice, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import { HandoverOneScreen } from '../booking/handover';
import { Radios, Select, Small, useCall } from '../booking/parts';
import { addShot, dropShots, useShots } from './camera-queue';

// The field portal's Camera tab (web features/field-portal/CameraTab.tsx, REQ-953; REQ-1131: every website feature in the
// app). Choose the booking (today's, or type another number), or none: those photos go to the Unsorted tray. The phone's
// camera comes back after each photo until it is closed. Every photo is kept in the app until it is sent (camera-queue.ts),
// never in the phone's camera roll; Finish opens that booking's check-in or check-out with its photos on it.
type Target = { id: string; number: string; label: string };
type Kind = 'pickup' | 'return';
const word = (k: Kind) => (k === 'pickup' ? 'check-in' : 'check-out');

export const CameraTab: ClientComp<{ bookings: Target[] }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const list = p.bookings ?? [];
  const [target, setTarget] = useState<Target | null>(list[0] ?? null);
  const [other, setOther] = useState('');
  const [stage, setStage] = useState('');
  const [kind, setKind] = useState<Kind>('pickup');
  const [note, setNote] = useState<string | null>(null);
  const [finish, setFinish] = useState<{ target: Target; kind: Kind; ids: string[]; photos: Array<{ bucket: string; path: string; angle: string | null }> } | null>(null);
  const shots = useShots();
  const waiting = shots.filter((s) => !s.sent);
  const refused = waiting.filter((s) => s.refused);
  const ready = target ? shots.filter((s) => s.sent && s.booking === target.id && s.kind === kind) : [];
  const left = [...new Map(shots.filter((s) => s.sent && !ready.includes(s)).map((s) => [`${s.booking}:${s.kind}`, s])).values()];
  // the tray's count follows the photos that went to it
  const loose = waiting.filter((s) => !s.booking).length;
  const before = useRef(loose);
  useEffect(() => { if (loose < before.current) ctx.reload(); before.current = loose; }, [loose]); // eslint-disable-line react-hooks/exhaustive-deps

  const useOther = async () => {
    const n = other.trim().toUpperCase();
    if (!n) return;
    const r = (await fn('todo.handoverBookingId', { number: n })) as { ok: boolean; data?: { id: string }; message?: string };
    if (!r.ok || !r.data) { setNote(r.message ?? 'That booking could not be found.'); return; }
    setTarget({ id: r.data.id, number: n, label: n }); setNote(null);
  };
  const shoot = async () => {
    setNote(null);
    for (;;) {
      const r = await takePhoto();
      if (!r.ok) { setNote(photoProblem(r)); return; }
      if (!(await addShot(r.shot.uri, { booking: target?.id ?? null, number: target?.number ?? null, kind, angle: stage }))) { setNote('The photo could not be kept on this phone. Free some space, then try again.'); return; }
    }
  };
  const options: Array<[string, string]> = [['', 'No booking yet (goes to Unsorted)'], ...(target && !list.some((b) => b.id === target.id) ? [[target.id, target.label] as [string, string]] : []), ...list.map((b) => [b.id, b.label] as [string, string])];
  if (finish) return (
    <View testID="camera-finish" style={{ gap: space.sm }}>
      <Button label="Back to the camera" variant="outline" onPress={() => setFinish(null)} testID="cam-back" />
      <HandoverOneScreen p={{ booking: finish.target.id, number: finish.target.number, kind: finish.kind, who: 'staff', initialPhotos: finish.photos, onSaved: () => void dropShots(finish.ids) }} ctx={ctx} />
    </View>
  );
  return (
    <View testID="camera-tab" style={{ gap: space.md }}>
      <Select label="Booking" value={target?.id ?? ''} options={options} onChange={(id) => setTarget(id ? list.find((b) => b.id === id) ?? target : null)} testID="cam-booking" />
      <Row style={{ gap: space.sm, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}><Field label="Another booking number" placeholder="CC-10001" autoCapitalize="characters" value={other} onChangeText={setOther} testID="cam-other" /></View>
        <Button label="Use it" variant="outline" onPress={() => void useOther()} testID="cam-use" />
      </Row>
      <Select label="What the next photos show" value={stage} options={[['', 'Any (tag it later)'], ...ANGLES.map(([k, l]) => [k, l] as [string, string]), ['dashboard', angleLabel('dashboard')]]} onChange={setStage} testID="cam-stage" />
      {target ? <Radios label="Photos are for" value={kind} onChange={setKind} options={[['pickup', 'Check-in (pickup)'], ['return', 'Check-out (return)']]} testID="cam-kind" /> : null}
      {note ? <Notice tone="bad">{note}</Notice> : null}
      <Button label="Open the camera" variant={ready.length ? 'outline' : 'primary'} onPress={() => void shoot()} testID="cam-open" />
      {waiting.length || ready.length ? <Small testID="cam-count">{[target ? `${ready.length} uploaded for ${target.number}` : '', waiting.length ? `${waiting.length} kept on this phone until sent` : ''].filter(Boolean).join(', ')}.</Small> : null}
      {refused.map((s) => <Row key={s.id} style={{ gap: space.sm }}><View style={{ flex: 1 }}><Small>{s.angle ? angleLabel(s.angle) : 'Photo'}: {s.refused}</Small></View>
        <Button label="Remove" variant="outline" size="sm" onPress={() => void dropShots([s.id])} /></Row>)}
      {left.map((s) => <Button key={`${s.booking}:${s.kind}`} label={`Not finished: ${s.number}, ${word(s.kind)}`} variant="outline" size="sm" testID="cam-left"
        onPress={() => { setTarget({ id: s.booking!, number: s.number ?? '', label: s.number ?? '' }); setKind(s.kind); }} />)}
      {target ? <Button label={ready.length ? `Finish the ${word(kind)} with these photos` : `Open the ${word(kind)}`} variant={ready.length ? 'primary' : 'outline'} testID="cam-finish"
        onPress={() => setFinish({ target, kind, ids: ready.map((s) => s.id), photos: ready.map((s) => ({ ...s.sent!, angle: s.angle || null })) })} /> : null}
    </View>
  );
};
