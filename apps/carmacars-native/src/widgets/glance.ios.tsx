import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, lineLimit, minimumScaleFactor, monospacedDigit, padding, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { GlanceCard } from '@/shared';

// REQ-1123: the CarmaCars widget on the home screen (small, medium) and the lock screen (circular, rectangular, inline).
// One card from the server's glance read (web features/glance/model.ts): Admin's To do count, staff's check-ins and
// check-outs today, the renter's trip and its live countdown, the owner's month. Black with the brand red, as the app's
// heroes. Everything it uses is declared inside the function: the widget runs on its own, away from the app.
// The card travels as JSON text: iOS keeps widget data as a property list, which cannot hold a null
// (Dec 13: 1.0.16/1.0.17 closed at launch on `card: null`). Only strings, never null.
export type GlanceProps = { card: string; state: 'new' | 'out' | 'in' };

const Glance = (props: GlanceProps, env: WidgetEnvironment) => {
  'widget';
  const RED = '#E30613';
  const c = (props.card ? JSON.parse(props.card) : null) as GlanceCard | null;
  // without a card: what to do about it, in two or three words, and the line under it
  const empty = props.state === 'out' ? { big: 'Sign in', small: 'to see your day in CarmaCars', short: 'Sign in' }
    : props.state === 'in' ? { big: 'All clear', small: 'Nothing needs you', short: 'Clear' }
      : { big: 'Open CarmaCars', small: 'to show your day here', short: 'Open' };
  const url = `carmacars://${(c?.path ?? '/').replace(/^\//, '')}`;
  const until = c?.until ? new Date(c.until) : null;
  const live = until && until.getTime() > Date.now();
  const fam = env.widgetFamily ?? 'systemSmall';
  if (fam === 'accessoryInline') {
    return <Text modifiers={[widgetURL(url)]}>{c ? `${c.title}: ${c.big} ${c.small}` : `CarmaCars: ${empty.big === 'Open CarmaCars' ? 'open to see your day' : empty.big.toLowerCase()}`}</Text>;
  }
  if (fam === 'accessoryCircular') {
    return (
      <VStack modifiers={[widgetURL(url), containerBackground('clear', 'widget')]}>
        {c ? <Text modifiers={[font({ size: 20, weight: 'bold' }), minimumScaleFactor(0.5), lineLimit(1), monospacedDigit()]}>{c.who === 'renter' ? 'Trip' : c.big}</Text> : <Image systemName={props.state === 'in' ? 'checkmark' : 'car.fill'} size={18} />}
        <Text modifiers={[font({ size: 10 }), lineLimit(1), minimumScaleFactor(0.7)]}>{c ? c.title : empty.short}</Text>
      </VStack>);
  }
  if (fam === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" modifiers={[widgetURL(url), containerBackground('clear', 'widget')]}>
        <Text modifiers={[font({ size: 13, weight: 'semibold' }), lineLimit(1)]}>{c ? c.title : 'CarmaCars'}</Text>
        <Text modifiers={[font({ size: 15, weight: 'bold' }), lineLimit(1), minimumScaleFactor(0.6)]}>{c ? c.big : empty.big}</Text>
        {live && until ? <Text date={until} dateStyle="relative" modifiers={[font({ size: 12 }), lineLimit(1)]} /> : <Text modifiers={[font({ size: 12 }), lineLimit(1)]}>{c ? c.small : empty.small}</Text>}
      </VStack>);
  }
  const wide = fam === 'systemMedium' || fam === 'systemLarge' || fam === 'systemExtraLarge';
  return (
    <VStack alignment="leading" spacing={4} modifiers={[widgetURL(url), containerBackground('#0A0A0A', 'widget'), padding({ all: 2 })]}>
      <HStack>
        <Text modifiers={[font({ size: 12, weight: 'heavy' }), foregroundStyle(RED)]}>CARMA</Text>
        <Spacer />
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle('#B3B3B3'), lineLimit(1)]}>{c ? c.title : ''}</Text>
      </HStack>
      <Spacer />
      <Text modifiers={[font({ size: (c ? c.big : empty.big).length > 9 ? 22 : 40, weight: 'bold' }), foregroundStyle('#FFFFFF'), lineLimit(2), minimumScaleFactor(0.5), monospacedDigit()]}>
        {c ? c.big : empty.big}
      </Text>
      {live && until
        ? <HStack spacing={4}><Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3'), lineLimit(1)]}>{c?.small ?? ''}</Text><Text date={until} dateStyle="relative" modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle('#FFFFFF'), lineLimit(1)]} /></HStack>
        : <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3'), lineLimit(2)]}>{c ? c.small : empty.small}</Text>}
      {wide && c ? c.lines.map((l, i) => <Text key={i} modifiers={[font({ size: 12 }), foregroundStyle('#D9D9D9'), lineLimit(1)]}>{l}</Text>) : null}
    </VStack>);
};

export default createWidget<GlanceProps>('Glance', Glance, { card: '', state: 'new' });
