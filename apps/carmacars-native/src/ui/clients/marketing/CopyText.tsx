// Mirrors web/src/features/ads/CopyText.tsx
import { Text, TextInput, View } from 'react-native';
import { color, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, Row, Small } from '@/ui/kit';
import { useCopy } from './_ui';

// A text to paste into another site (migration 0167): shown whole, with a Copy button and the count against the channel's limit.
export const CopyText: ClientComp<{ label: string; value: string; rows?: number; max?: number | null; testId?: string }> = ({ p }) => {
  const [copied, copy] = useCopy();
  const rows = p.rows ?? 1;
  const over = p.max ? p.value.length > p.max : false;
  return (
    <View style={{ marginBottom: space.md }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={type.label}>{p.label}</Text>
        <Small style={over ? { color: color.red } : undefined}>{p.max ? `${p.value.length} of ${p.max} characters` : `${p.value.length} characters`}{over ? ': too long' : ''}</Small>
      </Row>
      <TextInput testID={p.testId} accessibilityLabel={p.label} editable={false} selectTextOnFocus multiline={rows > 1} numberOfLines={rows} value={p.value}
        style={[type.body, { marginTop: space.xs, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, padding: space.md, backgroundColor: color.field, minHeight: rows > 1 ? 24 * rows : undefined }]} />
      <View style={{ marginTop: space.sm, alignItems: 'flex-start' }}>
        <Button label={copied ? 'Copied' : `Copy ${p.label.toLowerCase()}`} variant="outline" onPress={() => void copy(p.value)} testID={p.testId ? `${p.testId}-copy` : undefined} />
      </View>
    </View>
  );
};
