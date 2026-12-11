import { Text } from 'react-native';
import { type } from '@/theme';

// components/WhyDisabled.tsx: the hint beside a greyed-out button, saying what to do first; only while there is a reason.
export const Why = ({ why, testID }: { why: string | false | null | undefined; testID?: string }) =>
  why ? <Text testID={testID} accessibilityLiveRegion="polite" style={[type.small, { marginTop: -4, marginBottom: 8 }]}>{why}</Text> : null;
