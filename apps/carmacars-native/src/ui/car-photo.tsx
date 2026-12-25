import { useEffect, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageProps } from 'expo-image';
import { color } from '@/theme';
import { img } from '@/ui/book/img';
import { Icon } from '@/ui/icons';

/** REQ-1323: a car's photo, one part for every list and page. With no photo, or one that does not load, a car on grey
 *  stands in its place, never a blank box. */
export function CarPhoto({ uri, alt, style, icon = 36, ...rest }: { uri?: string | null; alt?: string; style?: StyleProp<ViewStyle>; icon?: number } & Omit<ImageProps, 'source' | 'style' | 'alt'>) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [uri]);
  if (!uri || bad) return <View accessible={!!alt} accessibilityLabel={alt} style={[{ backgroundColor: color.field }, style, { alignItems: 'center', justifyContent: 'center' }]}><Icon name="car" size={icon} tint={color.quiet} /></View>;
  return <Image contentFit="cover" transition={200} accessibilityLabel={alt} {...rest} source={{ uri: img(uri) }} style={[{ backgroundColor: color.field }, style] as ImageProps['style']} onError={() => setBad(true)} />;
}
