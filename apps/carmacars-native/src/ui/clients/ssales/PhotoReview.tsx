import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { Image } from 'expo-image';
import { color, radius, space, type } from '@/theme';
import { Button, Check, H2, Notice, useReducedMotion } from '@/ui/kit';
import type { ClientComp, ClientProps } from '../types';
import { Msg, Pick, useVa, Why } from './parts';

// web features/va/PhotoReview.tsx: the pickup and return sets side by side, one row per shot, a tap enlarges; missing
// shots are listed at the top, and "Ask for a re-shoot" gives a field job for the chosen shots.
interface Shot { seq: number; shot: string; guide: string | null }
interface Side { id: string; completed_at: string | null; performed_by_name: string | null; missing: string[]; photos: Array<{ seq: number; shot: string; src: string | null }>;
  reshoots: Array<{ id: string; status: string; shots: string[]; scheduled_at: string; assignee: string | null }> }
type P = { booking: string; shots: Shot[]; pickup: Side | null; ret: Side | null; staff: Array<{ id: string; name: string }> };
const nice = (s: string) => s.replace(/_/g, ' ');

function Review({ p: { booking, shots, pickup, ret, staff }, ctx }: ClientProps<P>) {
  const va = useVa();
  const reduce = useReducedMotion();
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null);
  const [which, setWhich] = useState<'pickup' | 'return'>(ret ? 'return' : 'pickup');
  const side = which === 'return' ? ret : pickup;
  const [chosen, setChosen] = useState<string[]>(() => (ret ?? pickup)?.missing ?? []);
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const photo = (s: Side | null, shot: string) => s?.photos.filter((x) => x.shot === shot).at(-1) ?? null;
  const sides: Array<[string, Side | null]> = [['Pickup', pickup], ['Return', ret]];
  const send = async () => {
    setPending(true);
    const r = await va('request_reshoot', { booking, which, shots: chosen, to: to || null });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: 'Re-shoot asked for: the field job is on the board.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  };
  const sets: Array<['pickup' | 'return', string]> = [...(pickup ? [['pickup', 'Pickup'] as ['pickup', string]] : []), ...(ret ? [['return', 'Return'] as ['return', string]] : [])];
  return (
    <View style={{ gap: space.md }}>
      {sides.map(([l, x]) => x && x.missing.length ? <Notice key={l} tone="warn" title={`${l}: missing`}>{x.missing.map(nice).join(', ')}</Notice> : null)}
      <View testID="photo-review" style={{ gap: space.md }}>
        {shots.map((s) => (
          <View key={s.shot} accessibilityLabel={nice(s.shot)}>
            <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.xs }]}>{s.seq}. {nice(s.shot)}</Text>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              {sides.map(([l, side2]) => {
                const x = photo(side2, s.shot);
                return x?.src ? (
                  <Pressable key={l} style={{ flex: 1 }} accessibilityRole="imagebutton" accessibilityLabel={`Enlarge the ${l.toLowerCase()} photo of the ${nice(s.shot)}`}
                    onPress={() => setZoom({ src: x.src!, alt: `${l}: ${nice(s.shot)}` })}>
                    <Image source={{ uri: x.src }} style={st.cell} contentFit="cover" accessibilityLabel={`${l}: ${nice(s.shot)}`} />
                    <Text style={type.small}>{l}</Text>
                  </Pressable>
                ) : <View key={l} style={[st.cell, st.missing]}><Text style={[type.small, { textAlign: 'center' }]}>{side2 ? `${l}: missing` : `${l}: no report yet`}</Text></View>;
              })}
            </View>
          </View>
        ))}
      </View>
      {pickup || ret ? (
        <View testID="reshoot">
          <H2>Ask for a re-shoot</H2>
          <Pick label="Which set" value={which} options={sets} onChange={(w) => { setWhich(w); setChosen((w === 'return' ? ret : pickup)?.missing ?? []); }} />
          <Text style={[type.label, { marginBottom: space.xs }]}>Shots to take again</Text>
          {shots.map((s) => <Check key={s.shot} label={nice(s.shot)} on={chosen.includes(s.shot)} onChange={(v) => setChosen((c) => v ? [...c, s.shot] : c.filter((y) => y !== s.shot))} />)}
          <Pick label="Field staff" value={to} options={[['', 'Whoever took the set'], ...staff.map((x) => [x.id, x.name] as [string, string])]} onChange={setTo} />
          {msg ? <Msg {...msg} /> : null}
          <Button testID="reshoot-send" label={pending ? 'Sending' : 'Ask for a re-shoot'} busy={pending} disabled={!chosen.length} onPress={() => void send()} style={{ alignSelf: 'flex-start', marginTop: space.sm }} />
          <Why why={!chosen.length ? 'Tick at least one shot to re-take first' : null} />
          {side?.reshoots.length ? <View style={{ marginTop: space.sm }}>{side.reshoots.map((j) => <Text key={j.id} style={type.small}>{'• '}{j.shots.map(nice).join(', ')}: {j.status.replace(/_/g, ' ')}{j.assignee ? `, ${j.assignee}` : ''}</Text>)}</View> : null}
        </View>
      ) : null}
      <Modal visible={!!zoom} transparent animationType={reduce ? 'none' : 'fade'} onRequestClose={() => setZoom(null)}>
        <Pressable style={st.zoom} onPress={() => setZoom(null)} accessibilityRole="button" accessibilityLabel="Close the enlarged photo">
          {zoom ? <Image source={{ uri: zoom.src }} style={{ width: '100%', height: '100%' }} contentFit="contain" accessibilityLabel={zoom.alt} /> : null}
        </Pressable>
      </Modal>
    </View>
  );
}
export const PhotoReview: ClientComp<P> = (props) => <Review {...props} />;

const st = StyleSheet.create({
  cell: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, backgroundColor: color.track },
  missing: { flex: 1, width: undefined, alignItems: 'center', justifyContent: 'center', padding: space.sm, borderWidth: 1, borderColor: color.line, borderStyle: 'dashed' },
  zoom: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', padding: space.md }
});
