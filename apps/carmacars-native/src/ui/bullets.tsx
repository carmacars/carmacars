import { Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { space, type } from '@/theme';

/** A list of points on a native screen: the mark in its own column, so a second line starts under the words (REQ-1323). */
export function Bullets({ items, ordered, small, textStyle, style }: { items: readonly string[]; ordered?: boolean; small?: boolean; textStyle?: StyleProp<TextStyle>; style?: StyleProp<ViewStyle> }) {
  const text = [small ? type.small : type.body, textStyle];
  return (
    <View style={[{ gap: space.xs }, style]}>
      {items.map((t, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space.sm }}>
          <Text style={text}>{ordered ? `${i + 1}.` : '•'}</Text>
          <Text style={[text, { flex: 1, minWidth: 0 }]}>{t}</Text>
        </View>
      ))}
    </View>
  );
}
