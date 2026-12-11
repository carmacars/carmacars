// Mirrors web/src/features/listing/MissingAngle.tsx
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Appear, Button, H3, Row, Small, Wrap } from '@/ui/kit';
import { MsgNotice, Muted, useStaff, useStaffRead, usePhotoUrl, type Msg } from './_ui';

// Release 36b (2200): "Make the missing angle". For a required angle the car has no photo of, the image model makes the view
// from the car's other approved photos. Each view is marked generated and waits for a person to approve it.
type Made = { id: string; shot: string; label: string; status: 'queued' | 'made' | 'needs_gemini' | 'failed' | 'approved' | 'rejected'; path: string | null; note: string | null; taken: boolean };
type Data = { ai_on: boolean; sources: number; missing: Array<{ shot: string; label: string }>; made: Made[] };
const STATUS: Record<Made['status'], string> = { queued: 'Being made', made: 'Waiting for approval', needs_gemini: 'Needs the image model', failed: 'Failed', approved: 'Approved: on the site', rejected: 'Rejected' };

export const MissingAngles: ClientComp<{ vehicle: string }> = ({ p }) => {
  const staff = useStaff();
  const url = usePhotoUrl();
  const { d, setD, reload } = useStaffRead<Data>('listing_angles', { vehicle: p.vehicle });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);
  const busy = d?.made.some((m) => m.status === 'queued') ?? false;
  useEffect(() => { if (!busy) return; const t = setInterval(reload, 8000); return () => clearInterval(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [busy]);
  if (!d) return null;
  const open = new Set(d.made.filter((m) => ['queued', 'made', 'approved'].includes(m.status)).map((m) => m.shot));
  const todo = d.missing.filter((m) => !open.has(m.shot));
  const act = async (name: string, args: Record<string, unknown>, ok: string) => {
    setPending(true);
    const r = await staff.doit<Data>(name, { vehicle: p.vehicle, ...args }, ['/cars']);
    setPending(false);
    if (r.ok) { setD(r.data); setMsg({ ok: true, text: ok }); } else setMsg({ ok: false, text: r.message });
  };
  return (
    <View testID="missing-angles" style={{ gap: space.sm }}>
      <H3>Make the missing angle</H3>
      <Muted>An AI view of an angle never photographed, made from this car&apos;s photos. You approve it before it shows; it shows after the real photos as &ldquo;AI view&rdquo;, never as the cover, and is never used for damage or condition records. A real photo always replaces it.</Muted>
      {!d.ai_on ? <View testID="missing-angles-off"><Small>The image model is off (Program settings &gt; Listings &gt; Showroom image model). It only uses the free daily allowance.</Small></View> : null}
      {d.ai_on && d.sources === 0 ? <Small>Approve at least one photo of the car first.</Small> : null}
      {todo.length === 0 && d.made.length === 0 ? <Small>Every required angle has a photo.</Small> : null}
      {d.ai_on && d.sources > 0 && todo.length > 0 ? (
        <Wrap>{todo.map((m) => <Button key={m.shot} label={`Make ${m.label}`} variant="outline" disabled={pending} testID={`angle-make-${m.shot}`}
          onPress={() => void act('listing_angle_make', { shot: m.shot }, `${m.label}: being made. It waits for your approval.`)} />)}</Wrap>) : null}
      {d.made.filter((m) => m.status !== 'rejected').map((m) => (
        <Appear key={m.id}><View testID={`angle-${m.shot}`} style={{ gap: space.xs, marginTop: space.sm }}>
          {m.path ? <Image source={{ uri: url(m.path) }} accessibilityLabel={`${m.label}, AI view`} style={{ width: '100%', aspectRatio: 3 / 2 }} contentFit="cover" /> : <Small>{STATUS[m.status]}</Small>}
          <Text style={type.body}><Text style={type.label}>{m.label}</Text> · AI view · {STATUS[m.status]}{m.taken ? ' (a real photo is used now)' : ''}{m.note && m.status !== 'approved' ? `: ${m.note}` : ''}</Text>
          <Row>
            {m.status === 'made' && !m.taken ? <Button label="Approve" disabled={pending} testID={`angle-approve-${m.shot}`} onPress={() => void act('listing_angle_decide', { id: m.id, action: 'approve' }, `${m.label}: approved, on the site after the real photos.`)} /> : null}
            {m.status !== 'queued' ? <Button label={m.status === 'approved' ? 'Take it off' : 'Reject'} variant="outline" disabled={pending} testID={`angle-reject-${m.shot}`}
              onPress={() => void act('listing_angle_decide', { id: m.id, action: 'reject' }, `${m.label}: rejected. You can make it again.`)} /> : null}
          </Row>
        </View></Appear>))}
      <MsgNotice m={msg} />
    </View>
  );
};
