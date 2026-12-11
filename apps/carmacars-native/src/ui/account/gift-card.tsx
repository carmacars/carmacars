import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { cents } from '@/logic/account/words';
import { color, font, radius, shadow, space } from '@/theme';

// The gift card as people see it (features/gift-cards/GiftCardFace.tsx): black with the brand's red glow, the amount
// large, who it is for and, once paid, the code.
export function GiftCardFace({ amountCents, to, kindLabel, code, rentalText }: { amountCents: number | null; to: string; kindLabel: string; code: string | null; rentalText?: string | null }) {
  return (
    <View accessibilityRole="image" accessibilityLabel={`CarmaCars ${kindLabel.toLowerCase()}${amountCents ? ` of ${cents(amountCents)}` : ''} for ${to}`} style={s.card} testID="gift-card-face">
      <Svg style={s.glow} viewBox="0 0 100 100" pointerEvents="none">
        <Defs><RadialGradient id="g" cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse"><Stop offset="0" stopColor={color.red} stopOpacity={0.9} /><Stop offset="0.7" stopColor={color.red} stopOpacity={0} /></RadialGradient></Defs>
        <Circle cx="50" cy="50" r="50" fill="url(#g)" />
      </Svg>
      <View style={s.top}><Text style={s.brand}>CarmaCars</Text><Text style={s.kind}>{kindLabel.toUpperCase()}</Text></View>
      <Text style={s.amt} adjustsFontSizeToFit numberOfLines={1}>{amountCents ? cents(amountCents) : '$0.00'}</Text>
      <View>
        <Text style={s.to}>For {to}</Text>
        {rentalText ? <Text style={s.code}>{rentalText}</Text> : null}
        {code ? <Text style={s.code} selectable testID="gift-card-code">{code}</Text> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { aspectRatio: 1.586, width: '100%', borderRadius: radius.lg, backgroundColor: color.black, padding: space.lg, overflow: 'hidden', justifyContent: 'space-between', ...shadow },
  glow: { position: 'absolute', right: '-20%', bottom: '-45%', width: '75%', aspectRatio: 1 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md },
  brand: { color: color.white, fontFamily: font.displayHeavy, fontStyle: 'italic', fontSize: 22 },
  kind: { color: color.quiet, fontFamily: font.semi, fontSize: 11, letterSpacing: 1, textAlign: 'right', flexShrink: 1 },
  amt: { color: color.white, fontFamily: font.displayHeavy, fontSize: 44, lineHeight: 48, fontVariant: ['tabular-nums'] },
  to: { color: color.white, fontFamily: font.semi, fontSize: 15 },
  code: { color: color.quiet, fontFamily: font.display, letterSpacing: 1.2, fontVariant: ['tabular-nums'] }
});
