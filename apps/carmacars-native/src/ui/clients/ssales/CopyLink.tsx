import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, radius, space, type } from '@/theme';
import { Button } from '@/ui/kit';
import type { ClientComp, ClientProps } from '../types';
import { shareLink } from './parts';

// web features/staff-recruits/CopyLink.tsx (5135): the invite link with Copy (the person pastes it into a text or a post).
function Copy({ p: { link } }: ClientProps<{ link: string }>) {
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ gap: space.sm }}>
      <Text testID="recruit-link-text" selectable style={[type.small, { color: color.ink, backgroundColor: color.field, borderRadius: radius.sm, padding: space.sm }]}>{link}</Text>
      <Button testID="recruit-link-copy" label={copied ? 'Copied' : 'Copy the link'} onPress={() => void shareLink(link).then(setCopied)} style={{ alignSelf: 'flex-start' }} />
      <Text accessibilityLiveRegion="polite" style={type.small}>{copied ? 'Paste it into a text, an email or a post.' : ''}</Text>
    </View>
  );
}
export const CopyLink: ClientComp<{ link: string }> = (props) => <Copy {...props} />;
