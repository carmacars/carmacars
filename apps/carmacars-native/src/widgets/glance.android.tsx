import { Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, openURL, padding, paddingAll, width } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';
import type { GlanceBoard } from '@/shared';
import type { GlanceProps } from './props';

// REQ-1123: the CarmaCars widget on an Android home screen: the same board as the iPhone widget (glance.ios.tsx), in the
// components Android widgets draw (no running countdown there, so "Return in" reads "Return" with its day and time below): the figure to read first, the counts, then the next check-ins and check-outs.
const Glance = (props: GlanceProps) => {
  'widget';
  const TONE = { red: '#FF4D57', amber: '#FFB340', green: '#32D74B', blue: '#5AB0FF', grey: '#A1A1A6' } as const;
  const b = (props.board ? JSON.parse(props.board) : null) as GlanceBoard | null;
  // without a board: what to do about it, in two or three words, and the line under it
  const empty = props.state === 'out' ? { big: 'Sign in', small: 'to see your day in CarmaCars' }
    : props.state === 'in' ? { big: 'All clear', small: 'Nothing needs you' }
      : { big: 'Open CarmaCars', small: 'to show your day here' };
  const link = (path: string) => openURL(`carmacars://${path.replace(/^\//, '')}`);
  const value = b ? b.lead.value : empty.big;
  return (
    <Column modifiers={[fillMaxSize(), background('#0F0B0C'), paddingAll(14), link(b ? b.path : '/')]}>
      <Row modifiers={[fillMaxWidth()]} verticalAlignment="bottom">
        <Text color="#FFFFFF" maxLines={1} style={{ fontSize: value.length > 7 ? 20 : 34, fontWeight: 'bold' }}>{value}</Text>
        <Spacer modifiers={[width(8)]} />
        <Text color={b ? TONE[b.lead.tone] : '#A1A1A6'} maxLines={1} style={{ fontSize: 14, fontWeight: 'bold' }}>{b ? (b.lead.until ? b.lead.label.replace(/ in$/, '') : b.lead.label) : empty.small}</Text>
      </Row>
      {b && b.stats.length ? <Spacer modifiers={[height(8)]} /> : null}
      {b && b.stats.length ? (
        <Row modifiers={[fillMaxWidth(), background('#262021'), cornerRadius(12), padding(8, 7, 8, 7)]}>
          {b.stats.map((s) => (
            <Column key={s.label} modifiers={[width(62), link(s.path)]} horizontalAlignment="center">
              <Text color={s.tone === 'grey' ? '#FFFFFF' : TONE[s.tone]} maxLines={1} style={{ fontSize: 17, fontWeight: 'bold' }}>{s.value}</Text>
              <Text color="#A1A1A6" maxLines={1} style={{ fontSize: 10 }}>{s.label}</Text>
            </Column>))}
        </Row>) : null}
      {b ? <Spacer modifiers={[height(8)]} /> : null}
      {b ? b.next.slice(0, 3).map((n, i) => (
        <Row key={String(i)} modifiers={[fillMaxWidth(), padding(0, 2, 0, 2), link(n.path)]}>
          <Text color={n.late ? TONE.red : n.kind === 'in' ? TONE.blue : TONE.amber} maxLines={1} style={{ fontSize: 12, fontWeight: 'bold' }}>{n.time}</Text>
          <Spacer modifiers={[width(8)]} />
          <Text color="#FFFFFF" maxLines={1} style={{ fontSize: 12 }}>{`${n.kind === 'in' ? 'Out' : 'Back'}: ${n.car}`}</Text>
        </Row>)) : null}
      {b && !b.next.length && b.nothing ? <Text color="#A1A1A6" maxLines={1} style={{ fontSize: 12 }}>{b.nothing}</Text> : null}
    </Column>);
};

export default createWidget<GlanceProps>('Glance', Glance, { board: '', at: '', state: 'new' });
