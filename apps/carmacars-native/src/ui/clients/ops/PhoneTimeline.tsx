// Mirrors web/src/features/phone/PhoneTimeline.tsx (PhoneTimeline): calls and texts on a record, newest first.
import { Text, View } from 'react-native';
import { Appear, Small } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import type { PhoneTimelineData } from './_web';
import { Bold, Lnk, when } from './_kit';
import { CallBodyView } from './CallBody';

const addQuery = (base: string, q: Record<string, string>) => { const s = new URLSearchParams(q).toString(); return s ? `${base}${base.includes('?') ? '&' : '?'}${s}` : base; };

export const PhoneTimeline: ClientComp<{ t: PhoneTimelineData | null; inbox: string }> = ({ p, ctx }) => {
  const t = p.t;
  if (!t) return <Small>Not available.</Small>;
  if (!t.items.length) return <View testID="phone-timeline-empty"><Small>No calls or texts with {t.threads.length ? t.threads.map((x) => x.display).join(', ') : 'this person'} yet.</Small></View>;
  return (
    <View testID="phone-timeline" style={{ gap: space.md }}>
      {t.items.map((m) => (
        <Appear key={m.id}>
          <View style={{ gap: space.xs, paddingLeft: space.md, borderLeftWidth: 3, borderLeftColor: m.missed ? color.red : color.line }}>
            <Text style={type.small}><Bold>{m.kind === 'call' ? (m.missed ? 'Missed call' : m.direction === 'in' ? 'Call in' : 'Call out') : m.direction === 'in' ? 'Text in' : 'Text out'}</Bold>{' '}
              {when(m.at)} · {m.number}{m.booking_number ? ` · ${m.booking_number}` : ''}{m.direction === 'out' && m.by ? ` · ${m.kind === 'call' ? 'Called' : 'Sent'} by ${m.by}` : ''}</Text>
            {m.kind === 'text' ? <Text style={type.body}>{m.body}</Text> : <CallBodyView m={m} />}
          </View>
        </Appear>))}
      {t.threads.map((x) => <Lnk key={x.id} label={`Open ${x.display} in Texts and calls`} onPress={() => ctx.open(addQuery(p.inbox, { inbox: 'phone', id: x.id }))} />)}
    </View>
  );
};
