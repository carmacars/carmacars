import { Text } from 'react-native';
import { PLAN_TERMS } from '@/logic/renter/shared';
import { openSite } from '@/native';
import { color, space, type } from '@/theme';

/** REQ-1448: who provides the Protection Plan and its terms (the site's PlanTerms). `link` off on the customer tablet. */
export function PlanTerms({ link = true }: { link?: boolean }) {
  return (
    <Text style={[type.small, { marginBottom: space.sm }]}>{`Protection Plan: ${PLAN_TERMS.by} `}
      {link ? <Text accessibilityRole="link" style={{ color: color.red, textDecorationLine: 'underline' }} onPress={() => void openSite(PLAN_TERMS.url)} testID="plan-terms-link">{PLAN_TERMS.link}</Text> : null}
    </Text>
  );
}
