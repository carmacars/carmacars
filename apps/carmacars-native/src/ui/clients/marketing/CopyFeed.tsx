// Mirrors web/src/features/channels/CopyFeed.tsx
import { Linking, Pressable, Text } from 'react-native';
import { color, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, Row } from '@/ui/kit';
import { useCopy } from './_ui';

// A channel's feed address: a button that copies it (the address itself is long; a link opens it).
export const CopyFeed: ClientComp<{ url: string; label: string }> = ({ p }) => {
  const [done, copy] = useCopy();
  return (
    <Row>
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(p.url)} hitSlop={8}><Text style={[type.small, { color: color.red, textDecorationLine: 'underline' }]}>{p.label}</Text></Pressable>
      <Button label={done ? 'Copied' : 'Copy'} variant="outline" hint={`Copy the ${p.label} feed address`} onPress={() => void copy(p.url)} />
    </Row>
  );
};
