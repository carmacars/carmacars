import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { activityBackgroundTint, background, font, foregroundStyle, frame, lineLimit, monospacedDigit, multilineTextAlignment, padding, shadow, shapes, strokeBorder } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

// REQ-1191: the work Live Activity on the lock screen and in the Dynamic Island: a staff member's next check-in or check-out
// with a countdown to its time, an owner's car that is out now, or a renter's roadside help (an open accident or breakdown with its report clock). Started and kept up to date by the app (sync.ts) from the
// glance read; a tap opens the page. Never a person's name, a phone number or an address: a booking number and a car.
// props.until is '' when there is no clock (an owner's car that is out).
export type WorkProps = { kind: 'job' | 'owner' | 'help'; title: string; detail: string; until: string; path: string };

const Work = (p: WorkProps, env: LiveActivityEnvironment) => {
  'widget';
  const RED = '#E30613';
  // a clock takes only its own width: without a frame it asks for half the row and cuts the title
  const clock = p.until !== '';
  const due = clock ? new Date(p.until) : new Date();
  // past its time there is nothing to count down: it says so instead of an empty space
  const late = clock && (env.isStale || due.getTime() <= Date.now());
  const icon = p.kind === 'job' ? 'checkmark.circle.fill' : p.kind === 'help' ? 'exclamationmark.triangle.fill' : 'car.fill';
  const tint = env.isLuminanceReduced ? '#FFFFFF' : RED;
  // REQ-1369: the design kit's raised red tile, as on the widgets (an activity holds 4 KB: no picture of the car)
  const TILE = [background({ type: 'linearGradient', colors: ['#F0323D', '#A80C15'], startPoint: { x: 0.5, y: 0 }, endPoint: { x: 0.5, y: 1 } }, shapes.roundedRectangle({ cornerRadius: 13 })),
    strokeBorder({ content: { type: 'linearGradient', colors: ['#FFFFFF80', '#FFFFFF00'], startPoint: { x: 0.5, y: 0 }, endPoint: { x: 0.5, y: 1 } }, style: { lineWidth: 1 }, shape: 'roundedRectangle' as const, cornerRadius: 13 }), shadow({ color: '#00000080', radius: 4, y: 3 })];
  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint('#1B1B1F')]}>
        <Image systemName={icon} modifiers={[font({ size: 20, weight: 'semibold' }), foregroundStyle('#FFFFFF'), frame({ width: 46, height: 46 }), ...(env.isLuminanceReduced ? [] : TILE)]} />
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 17, weight: 'bold' }), foregroundStyle('#FFFFFF'), lineLimit(1)]}>{p.title}</Text>
          <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3'), lineLimit(1)]}>{p.detail}</Text>
        </VStack>
        <Spacer />
        {late ? <Text modifiers={[font({ size: 22, weight: 'heavy' }), foregroundStyle('#FFFFFF'), monospacedDigit()]}>Due now</Text> : clock ? <Text timerInterval={{ lower: new Date(), upper: due }} modifiers={[font({ size: 22, weight: 'heavy' }), foregroundStyle('#FFFFFF'), monospacedDigit(), multilineTextAlignment('trailing'), frame({ width: 104, alignment: 'trailing' })]} /> : <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3')]}>out now</Text>}
      </HStack>),
    compactLeading: <Image systemName={icon} color={tint} />,
    compactTrailing: late ? <Text modifiers={[monospacedDigit(), font({ size: 14, weight: 'semibold' })]}>Due now</Text> : clock ? <Text timerInterval={{ lower: new Date(), upper: due }} modifiers={[monospacedDigit(), font({ size: 14, weight: 'semibold' }), multilineTextAlignment('trailing'), frame({ width: 62, alignment: 'trailing' })]} /> : <Text modifiers={[font({ size: 12 })]}>out</Text>,
    minimal: <Image systemName={icon} color={tint} />,
    expandedLeading: (
      <VStack alignment="leading" modifiers={[padding({ all: 8 })]}>
        <Image systemName={icon} color={tint} />
      </VStack>),
    expandedTrailing: late ? <Text modifiers={[padding({ all: 8 }), font({ size: 22, weight: 'bold' }), monospacedDigit()]}>Due now</Text> : clock ? <Text timerInterval={{ lower: new Date(), upper: due }} modifiers={[padding({ all: 8 }), font({ size: 22, weight: 'bold' }), monospacedDigit(), multilineTextAlignment('trailing'), frame({ width: 120, alignment: 'trailing' })]} /> : <Text modifiers={[padding({ all: 8 }), font({ size: 13 })]}>out now</Text>,
    expandedBottom: (
      <VStack alignment="leading" modifiers={[padding({ all: 8 })]}>
        <Text modifiers={[font({ size: 16, weight: 'bold' }), lineLimit(1)]}>{p.title}</Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3'), lineLimit(1)]}>{p.detail}</Text>
      </VStack>),
  };
};

export default createLiveActivity<WorkProps>('Work', Work);
