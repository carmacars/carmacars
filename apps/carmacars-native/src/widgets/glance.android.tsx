import { Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, fillMaxSize, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';
import type { GlanceCard } from '@/shared';

// REQ-1123: the CarmaCars widget on an Android home screen: the same card as the iPhone widget (glance.ios.tsx), in the
// components Android widgets draw. A tap opens the app.
// The card travels as JSON text: iOS keeps widget data as a property list, which cannot hold a null
// (Dec 13: 1.0.16/1.0.17 closed at launch on `card: null`). Only strings, never null.
export type GlanceProps = { card: string; state: 'new' | 'out' | 'in' };

const Glance = (props: GlanceProps) => {
  'widget';
  const c = (props.card ? JSON.parse(props.card) : null) as GlanceCard | null;
  // without a card: what to do about it, in two or three words, and the line under it
  const empty = props.state === 'out' ? { big: 'Sign in', small: 'to see your day in CarmaCars' }
    : props.state === 'in' ? { big: 'All clear', small: 'Nothing needs you' }
      : { big: 'Open CarmaCars', small: 'to show your day here' };
  return (
    <Column modifiers={[fillMaxSize(), background('#0A0A0A'), paddingAll(14)]}>
      <Row>
        <Text color="#E30613" style={{ fontSize: 12, fontWeight: 'bold' }}>CARMA</Text>
        <Spacer />
        <Text color="#B3B3B3" maxLines={1} style={{ fontSize: 12 }}>{c ? c.title : ''}</Text>
      </Row>
      <Spacer />
      <Text color="#FFFFFF" maxLines={2} style={{ fontSize: (c ? c.big : empty.big).length > 9 ? 22 : 36, fontWeight: 'bold' }}>{c ? c.big : empty.big}</Text>
      <Text color="#B3B3B3" maxLines={2} style={{ fontSize: 13 }}>{c ? c.small : empty.small}</Text>
      {c ? c.lines.slice(0, 2).map((l, i) => <Text key={i} color="#D9D9D9" maxLines={1} style={{ fontSize: 12 }}>{l}</Text>) : null}
    </Column>);
};

export default createWidget<GlanceProps>('Glance', Glance, { card: '', state: 'new' });
