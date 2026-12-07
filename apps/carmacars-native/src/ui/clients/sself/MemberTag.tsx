import { Text, View } from 'react-native';
import type { ClientComp } from '../types';
import { space, type } from '@/theme';
import { CopyText } from './parts';

// features/staff-onboarding/MemberTag: the member tag to set in each WhatsApp group ("Darren - Sales"), Copy and the steps.
// The steps are TAG_STEPS of features/staff-onboarding/model.ts, copied word for word (that file is not shared yet).
const TAG_STEPS = ['Open the group in WhatsApp and tap its name at the top.', 'Tap your own name in the member list (or Edit member tag).',
  'Paste your member tag and save. Do it in each group you join.'];
export const MemberTag: ClientComp<{ tag: string; testId?: string }> = ({ p }) => (
  <View testID={p.testId}>
    <CopyText label="Member tag" value={p.tag} testID={p.testId ? `${p.testId}-value` : undefined} />
    <View style={{ gap: space.xs }}>
      {TAG_STEPS.map((s, i) => <Text key={s} style={type.small}>{`${i + 1}. ${s}`}</Text>)}
    </View>
  </View>
);
