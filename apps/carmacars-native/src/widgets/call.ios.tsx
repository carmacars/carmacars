import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { activityBackgroundTint, font, foregroundStyle, lineLimit, minimumScaleFactor, monospacedDigit, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

// REQ-1191: the call timer on the lock screen and in the Dynamic Island while the staff phone is on a call (Twilio Voice,
// src/ui/clients/sphone/voice.ts). Started when a call starts or rings, counts up from the moment it connects, ends when it
// hangs up. Local to the phone: the app starts and ends it, so no server or push is involved. Never a name or a number:
// "On a call" and the line. A tap opens the app.
export type CallProps = { title: string; detail: string; since: string; connected: boolean };

const Call = (p: CallProps, env: LiveActivityEnvironment) => {
  'widget';
  const RED = '#E30613';
  const GREEN = '#2EB872';
  const start = new Date(p.since);
  const far = new Date(start.getTime() + 8 * 3600_000);
  const tint = env.isLuminanceReduced ? '#FFFFFF' : p.connected ? GREEN : RED;
  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint('#0A0A0A')]}>
        <Image systemName="phone.fill" color={tint} />
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 17, weight: 'bold' }), foregroundStyle('#FFFFFF'), lineLimit(1), minimumScaleFactor(0.75)]}>{p.title}</Text>
          <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3'), lineLimit(1), minimumScaleFactor(0.85)]}>{p.detail}</Text>
        </VStack>
        <Spacer />
        {p.connected ? <Text timerInterval={{ lower: start, upper: far }} countsDown={false} modifiers={[font({ size: 22, weight: 'bold' }), foregroundStyle('#FFFFFF'), monospacedDigit()]} /> : null}
      </HStack>),
    compactLeading: <Image systemName="phone.fill" color={tint} />,
    compactTrailing: p.connected ? <Text timerInterval={{ lower: start, upper: far }} countsDown={false} modifiers={[monospacedDigit(), font({ size: 14, weight: 'semibold' })]} /> : <Text modifiers={[font({ size: 12 })]}>Ringing</Text>,
    minimal: <Image systemName="phone.fill" color={tint} />,
    expandedLeading: (
      <VStack alignment="leading" modifiers={[padding({ all: 8 })]}>
        <Image systemName="phone.fill" color={tint} />
      </VStack>),
    expandedTrailing: p.connected ? <Text timerInterval={{ lower: start, upper: far }} countsDown={false} modifiers={[padding({ all: 8 }), font({ size: 22, weight: 'bold' }), monospacedDigit()]} /> : <Text modifiers={[padding({ all: 8 }), font({ size: 14 })]}>Ringing</Text>,
    expandedBottom: (
      <VStack alignment="leading" modifiers={[padding({ all: 8 })]}>
        <Text modifiers={[font({ size: 16, weight: 'bold' }), lineLimit(1), minimumScaleFactor(0.75)]}>{p.title}</Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle('#B3B3B3'), lineLimit(1), minimumScaleFactor(0.85)]}>{p.detail}</Text>
      </VStack>),
  };
};

export default createLiveActivity<CallProps>('Call', Call);
