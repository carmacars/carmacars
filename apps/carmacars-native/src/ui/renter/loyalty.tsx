import { Platform, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useAct, useApp } from '@/app-state';
import type { LoyaltyView } from '@/logic/renter/shared';
import { openSite } from '@/native';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Button, Card, Row, Small } from '@/ui/kit';
import { CopyButton } from '@/ui/account/parts';
import { IconTile } from '@/ui/look';

// The direct-booking loyalty card under the trips (the site's features/loyalty/LoyaltyCard.tsx): the tier and the points to
// the next one, the stamp card (8 trips to a card) with its Wallet pass, the next holiday weekend and the refer-a-friend link.
const CAR = 'M3 15l2-6c.4-1 1-1.5 2-1.5h10c1 0 1.6.5 2 1.5l2 6v3h-2v1.5h-2.5V18h-9v1.5H5V18H3zm3-1h12l-1.3-4H7.3zM6.5 16a1 1 0 100-2 1 1 0 000 2zm11 0a1 1 0 100-2 1 1 0 000 2z';

export function LoyaltyCard({ l, onRewards }: { l: LoyaltyView; onRewards: () => void }) {
  const { api, config } = useApp();
  const a = useAct();
  const wallet = async () => { const r = await a.act('wallet', () => api.call('me.rewardsWallet')); if (r.ok) await openSite(r.data.url, config?.site_url); };
  const showWallet = Platform.OS === 'ios' ? l.wallet.apple : l.wallet.google;
  return (
    <Appear><Card testID="loyalty-card">
      <Row style={{ gap: 12 }}>
        <IconTile icon="gift" size={44} tone="ink" />
        <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.eyebrow, { color: color.red }]}>Booking direct</Text><Text accessibilityRole="header" style={type.h3}>{l.tier}</Text></View>
        <View style={{ alignItems: 'flex-end' }}><Text style={{ fontFamily: font.displayHeavy, color: color.ink, fontSize: 28, lineHeight: 32, fontVariant: ['tabular-nums'] }}>{l.points}</Text><Small>points</Small></View>
      </Row>
      {l.ladder ? (<>
        <View accessibilityRole="progressbar" accessibilityLabel={l.ladder.line} accessibilityValue={{ min: 0, max: 100, now: Math.round(l.ladder.progress * 100) }}
          style={{ height: 8, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden', marginTop: space.sm }}>
          <View style={{ width: `${Math.round(l.ladder.progress * 100)}%`, height: 8, backgroundColor: color.red }} />
        </View>
        <Small style={{ color: color.muted, marginTop: space.xs }}>{l.ladder.line}</Small>
      </>) : null}
      <View testID="loyalty-stamps" style={{ marginTop: space.md }}>
        <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }} accessible accessibilityLabel={l.stamps.line}>
          {Array.from({ length: l.stamps.of }, (_, i) => (
            <View key={i} style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: i < l.stamps.on ? color.red : color.track }}>
              <Svg viewBox="0 0 24 24" width={20} height={20}><Path d={CAR} fill={i < l.stamps.on ? color.white : color.quiet} /></Svg>
            </View>))}
        </View>
        <Small style={{ color: color.muted, marginTop: space.xs }}>{l.stamps.line}</Small>
        {showWallet ? <Button label={Platform.OS === 'ios' ? 'Add to Apple Wallet' : 'Add to Google Wallet'} variant="outline" busy={!!a.busy} onPress={() => void wallet()} testID="loyalty-wallet" style={{ alignSelf: 'flex-start' }} /> : null}
      </View>
      <Button label="Rewards" variant="outline" size="sm" flat onPress={onRewards} style={{ alignSelf: 'flex-start', marginTop: space.md, marginBottom: 0 }} />
      {l.season ? <View testID="loyalty-season" style={{ backgroundColor: color.field, borderRadius: radius.md, padding: space.md, marginTop: space.md }}><Text style={type.body}>{l.season}</Text></View> : null}
      <View style={{ marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: color.track }}>
        <Text style={type.small}><Text style={{ fontFamily: font.semi, color: color.ink }}>Refer a friend.</Text> You both earn points on their first rental.</Text>
        <Text selectable style={[type.small, { color: color.ink, marginVertical: space.xs }]}>{l.referral_url}</Text>
        <CopyButton text={l.referral_url} label="Copy my link" done="Copied" />
      </View>
      {a.error ? <Small style={{ color: color.red }}>{a.error}</Small> : null}
    </Card></Appear>
  );
}
