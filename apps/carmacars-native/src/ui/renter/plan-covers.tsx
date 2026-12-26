import { Text } from 'react-native';
import { useApp } from '@/app-state';
import { PLAN_COVERS } from '@/logic/renter/shared';
import { color, space, type } from '@/theme';

/** REQ-1448: the link to what the Protection Plan covers (the site's PlanCovers). The customer tablet passes its own reader. */
export function PlanCovers({ onOpen }: { onOpen?: (path: string) => void }) {
  const { open } = useApp();
  return <Text accessibilityRole="link" style={[type.small, { color: color.red, textDecorationLine: 'underline', marginBottom: space.sm }]} onPress={() => (onOpen ?? open)(PLAN_COVERS.path)} testID="plan-covers-link">{PLAN_COVERS.link}</Text>;
}
