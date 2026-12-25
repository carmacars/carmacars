import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { MARK_SVG } from '@/shared';
import { color } from '@/theme';

// REQ-454: the CarmaCars mark, small and white, in the corner of every car photo, as the website's car cards and gallery
// (web styles/car-card.css .car-card__media::before, .gallery__mark): the brand kit's mark without its red square.
const WHITE_MARK = MARK_SVG.replace(/<rect[^>]*\/>/, '');

export function PhotoMark({ size = 22, corner = 'bottom' }: { size?: number; corner?: 'top' | 'bottom' }) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', right: 8, [corner]: 8, opacity: 0.8, shadowColor: color.black, shadowOpacity: 0.5, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } }}>
      <SvgXml xml={WHITE_MARK} width={size} height={size} />
    </View>
  );
}
