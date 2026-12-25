import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { activityBackgroundTint, background, font, foregroundStyle, frame, lineLimit, minimumScaleFactor, monospacedDigit, multilineTextAlignment, padding, shadow, shapes, strokeBorder, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

// REQ-1191, REQ-1364: the work Live Activity on the lock screen and in the Dynamic Island: the one thing with a clock that needs
// this person now (web/src/features/glance/model.ts workOf: a job, a claimed lead, a shift, an offer or a payment, a late return,
// an accident report, an owner's car). Started and kept up to date by the app (sync.ts) and by the server through Firebase; a
// tap opens the page. Never a person's name, a phone number or an address: a booking number and a car.
// props.until is '' when there is no clock (an owner's car that is out).
export type WorkProps = { kind: 'job' | 'owner' | 'help' | 'late' | 'lead' | 'shift' | 'offer' | 'pay'; title: string; detail: string; until: string; path: string };

const Work = (p: WorkProps, env: LiveActivityEnvironment) => {
  'widget';
  const RED = '#E30613';
  // a clock takes only its own width: without a frame it asks for half the row and cuts the title
  const clock = p.until !== '';
  const due = clock ? new Date(p.until) : new Date();
  const left = due.getTime() - Date.now();
  const wide = left < 3_600_000 ? 66 : left < 36_000_000 ? 88 : 104;
  // past its time there is nothing to count down: it says so instead of an empty space
  const late = clock && (env.isStale || due.getTime() <= Date.now());
  const icon = p.kind === 'job' ? 'checkmark.circle.fill' : p.kind === 'help' || p.kind === 'late' ? 'exclamationmark.triangle.fill' : p.kind === 'lead' ? 'phone.fill'
    : p.kind === 'shift' ? 'clock.fill' : p.kind === 'offer' ? 'tag.fill' : p.kind === 'pay' ? 'creditcard.fill' : 'car.fill';
  const past = p.kind === 'late' ? 'Late' : 'Due now';
  const none = p.kind === 'help' ? 'Overdue' : 'Out now';
  // the card's own page, so a tap opens what it says now, not what it said when it started (REQ-1364)
  const open = widgetURL(`carmacars://${p.path.replace(/^\//, '')}`);
  const tint = env.isLuminanceReduced ? '#FFFFFF' : RED;
  // REQ-1369: the design kit's raised red tile, as on the widgets (an activity holds 4 KB: no picture of the car)
  const TILE = [background({ type: 'linearGradient', colors: ['#F0323D', '#A80C15'], startPoint: { x: 0.5, y: 0 }, endPoint: { x: 0.5, y: 1 } }, shapes.roundedRectangle({ cornerRadius: 13 })),
    strokeBorder({ content: { type: 'linearGradient', colors: ['#FFFFFF80', '#FFFFFF00'], startPoint: { x: 0.5, y: 0 }, endPoint: { x: 0.5, y: 1 } }, style: { lineWidth: 1 }, shape: 'roundedRectangle' as const, cornerRadius: 13 }), shadow({ color: '#00000080', radius: 4, y: 3 })];
  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint('#1B1B1F'), open]}>
        <Image systemName={icon} modifiers={[font({ size: 20, weight: 'semibold' }), foregroundStyle('#FFFFFF'), frame({ width: 46, height: 46 }), ...(env.isLuminanceReduced ? [] : TILE)]} />
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 17, weight: 'bold' }), foregroundStyle('#FFFFFF'), lineLimit(1), minimumScaleFactor(0.75)]}>{p.title}</Text>
          <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3'), lineLimit(1), minimumScaleFactor(0.85)]}>{p.detail}</Text>
        </VStack>
        <Spacer />
        {late ? <Text modifiers={[font({ size: 22, weight: 'heavy' }), foregroundStyle('#FFFFFF'), monospacedDigit()]}>{past}</Text> : clock ? <Text timerInterval={{ lower: new Date(), upper: due }} modifiers={[font({ size: 22, weight: 'heavy' }), foregroundStyle('#FFFFFF'), monospacedDigit(), multilineTextAlignment('trailing'), frame({ width: wide, alignment: 'trailing' })]} /> : <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3')]}>{none}</Text>}
      </HStack>),
    compactLeading: <Image systemName={icon} color={tint} modifiers={[open]} />,
    compactTrailing: late ? <Text modifiers={[monospacedDigit(), font({ size: 14, weight: 'semibold' })]}>{past}</Text> : clock ? <Text timerInterval={{ lower: new Date(), upper: due }} modifiers={[monospacedDigit(), font({ size: 14, weight: 'semibold' }), multilineTextAlignment('trailing'), frame({ width: wide === 104 ? 78 : 62, alignment: 'trailing' })]} /> : <Text modifiers={[font({ size: 12 })]}>{none}</Text>,
    minimal: <Image systemName={icon} color={tint} modifiers={[open]} />,
    expandedLeading: (
      <VStack alignment="leading" modifiers={[padding({ all: 8 })]}>
        <Image systemName={icon} color={tint} />
      </VStack>),
    expandedTrailing: late ? <Text modifiers={[padding({ all: 8 }), font({ size: 22, weight: 'bold' }), monospacedDigit()]}>{past}</Text> : clock ? <Text timerInterval={{ lower: new Date(), upper: due }} modifiers={[padding({ all: 8 }), font({ size: 22, weight: 'bold' }), monospacedDigit(), multilineTextAlignment('trailing'), frame({ width: 120, alignment: 'trailing' })]} /> : <Text modifiers={[padding({ all: 8 }), font({ size: 13 })]}>{none}</Text>,
    expandedBottom: (
      <VStack alignment="leading" modifiers={[padding({ all: 8 }), open]}>
        <Text modifiers={[font({ size: 16, weight: 'bold' }), lineLimit(1), minimumScaleFactor(0.75)]}>{p.title}</Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3'), lineLimit(1), minimumScaleFactor(0.85)]}>{p.detail}</Text>
      </VStack>),
  };
};

export default createLiveActivity<WorkProps>('Work', Work);
