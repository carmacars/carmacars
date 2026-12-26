import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { activityBackgroundTint, background, font, foregroundStyle, frame, lineLimit, minimumScaleFactor, monospacedDigit, multilineTextAlignment, padding, shadow, shapes, strokeBorder } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

// REQ-1123: the trip's Live Activity on the lock screen and in the Dynamic Island, from a day before the pickup or the
// return until it is due: the car, "Pickup in" or "Return in" with a live countdown, and the booking number. Started and
// kept up to date by the app (src/widgets/sync.ts) from the glance read; a tap opens the trip.
export type TripProps = { car: string; label: string; until: string; number: string; pickup: boolean };

const Trip = (p: TripProps, env: LiveActivityEnvironment) => {
  'widget';
  const RED = '#E30613';
  // a clock takes only its own width: without a frame it asks for half the row and cuts the title
  const due = new Date(p.until);
  // past its time there is nothing to count down: it says so instead of an empty space
  const left = due.getTime() - Date.now();
  const wide = left < 3_600_000 ? 66 : left < 36_000_000 ? 88 : 104;
  const late = env.isStale || due.getTime() <= Date.now();
  const icon = p.pickup ? 'key.fill' : 'car.fill';
  const head = late ? (p.pickup ? 'Pickup' : 'Return') : p.pickup ? 'Pickup in' : 'Return in';
  const tint = env.isLuminanceReduced ? '#FFFFFF' : RED;
  // REQ-1369: the design kit's raised red tile, as on the widgets (an activity holds 4 KB: no picture of the car)
  const TILE = [background({ type: 'linearGradient', colors: ['#F0323D', '#A80C15'], startPoint: { x: 0.5, y: 0 }, endPoint: { x: 0.5, y: 1 } }, shapes.roundedRectangle({ cornerRadius: 13 })),
    strokeBorder({ content: { type: 'linearGradient', colors: ['#FFFFFF80', '#FFFFFF00'], startPoint: { x: 0.5, y: 0 }, endPoint: { x: 0.5, y: 1 } }, style: { lineWidth: 1 }, shape: 'roundedRectangle' as const, cornerRadius: 13 }), shadow({ color: '#00000080', radius: 4, y: 3 })];
  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint('#1B1B1F')]}>
        <Image systemName={icon} modifiers={[font({ size: 20, weight: 'semibold' }), foregroundStyle('#FFFFFF'), frame({ width: 46, height: 46 }), ...(env.isLuminanceReduced ? [] : TILE)]} />
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle('#B3B3B3'), lineLimit(1), minimumScaleFactor(0.85)]}>{p.label}</Text>
          <Text modifiers={[font({ size: 17, weight: 'bold' }), foregroundStyle('#FFFFFF'), lineLimit(1), minimumScaleFactor(0.75)]}>{p.car}</Text>
          <Text modifiers={[font({ size: 12 }), foregroundStyle('#B3B3B3')]}>{p.number}</Text>
        </VStack>
        <Spacer />
        <VStack alignment="trailing" spacing={2}>
          <Text modifiers={[font({ size: 12 }), foregroundStyle('#B3B3B3')]}>{head}</Text>
          {late ? <Text modifiers={[font({ size: 22, weight: 'heavy' }), foregroundStyle('#FFFFFF'), monospacedDigit()]}>Due now</Text> : <Text timerInterval={{ lower: new Date(), upper: due }} modifiers={[font({ size: 22, weight: 'heavy' }), foregroundStyle('#FFFFFF'), monospacedDigit(), multilineTextAlignment('trailing'), frame({ width: wide, alignment: 'trailing' })]} />}
        </VStack>
      </HStack>),
    compactLeading: <Image systemName={icon} color={tint} />,
    compactTrailing: late ? <Text modifiers={[monospacedDigit(), font({ size: 14, weight: 'semibold' })]}>Due now</Text> : <Text timerInterval={{ lower: new Date(), upper: due }} modifiers={[monospacedDigit(), font({ size: 14, weight: 'semibold' }), multilineTextAlignment('trailing'), frame({ width: wide === 104 ? 78 : 62, alignment: 'trailing' })]} />,
    minimal: <Image systemName={icon} color={tint} />,
    expandedLeading: (
      <VStack alignment="leading" modifiers={[padding({ all: 8 })]}>
        <Image systemName={icon} color={tint} />
        <Text modifiers={[font({ size: 12 }), foregroundStyle('#B3B3B3')]}>{head}</Text>
      </VStack>),
    expandedTrailing: (
      late ? <Text modifiers={[padding({ all: 8 }), font({ size: 22, weight: 'bold' }), monospacedDigit()]}>Due now</Text> : <Text timerInterval={{ lower: new Date(), upper: due }} modifiers={[padding({ all: 8 }), font({ size: 22, weight: 'bold' }), monospacedDigit(), multilineTextAlignment('trailing'), frame({ width: 120, alignment: 'trailing' })]} />),
    expandedBottom: (
      <VStack alignment="leading" modifiers={[padding({ all: 8 })]}>
        <Text modifiers={[font({ size: 16, weight: 'bold' }), lineLimit(1), minimumScaleFactor(0.75)]}>{p.car}</Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3'), lineLimit(1), minimumScaleFactor(0.85)]}>{`${p.label} · ${p.number}`}</Text>
      </VStack>),
  };
};

export default createLiveActivity<TripProps>('Trip', Trip);
