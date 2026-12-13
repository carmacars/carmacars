import { useRef } from 'react';
import { Share, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import ViewShot from 'react-native-view-shot';
import { useApp, useLoad } from '@/app-state';
import type { AccountResponses } from '@/logic/account/shared';
import { longDay } from '@/logic/account/words';
import { color, font, space, type } from '@/theme';
import { Appear, Busy, Button, Failed, Screen, Small } from '@/ui/kit';
import { GiftCardFace } from '@/ui/account/gift-card';

// The printable gift card (/gift-cards/card/[token], migration 3600): the link in the recipient's email and on the buyer's
// thank-you screen. The token is the card's secret. The web page prints; here the card is saved as a picture or printed
// from the phone's share sheet, and "Add it to my account" opens Gift cards with the code filled in.
type Card = AccountResponses['link.giftCard'];

export default function GiftCardLink() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api, open } = useApp();
  const face = useRef<{ capture?: () => Promise<string> } | null>(null);
  const r = useLoad<Card>(`link:gift:${token}`, () => api.call('link.giftCard', { params: { token } }));
  if (r.loading) return <Screen><Busy label="Opening your gift card" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const g = r.data;
  const save = async () => {
    const uri = await face.current?.capture?.().catch(() => null);
    if (uri) await Share.share({ url: uri, message: `CarmaCars gift card ${g.code}` }).catch(() => undefined);
  };
  return (
    <Screen testID="gift-print-page">
      <Stack.Screen options={{ title: 'Your CarmaCars gift card' }} />
      <Appear><ViewShot ref={face as never} options={{ format: 'png', result: 'tmpfile', quality: 1 }}>
        <GiftCardFace amountCents={g.initial_cents} to={g.recipient_name} kindLabel={g.kind_label} code={g.code} rentalText={g.rental_text} />
      </ViewShot></Appear>
      {g.message ? (
        <Appear delay={60}><View style={{ marginTop: space.lg }}>
          <Text style={[type.lead, { fontStyle: 'italic' }]}>&ldquo;{g.message}&rdquo;</Text>
          <Small>From {g.from_name}</Small>
        </View></Appear>
      ) : null}
      <Appear delay={120}><View style={{ marginTop: space.lg, marginBottom: space.md }}>
        <Text style={[type.body, { marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>How to use it.</Text> Sign in or create your account at carmacars.ca, open Gift cards and add the code. When you sign and pay for a booking, the balance is used before your card; what is left stays on the gift card.</Text>
        <Text style={type.body}>{g.expires_at ? `This voucher ends on ${longDay(g.expires_at)}.` : 'It never expires.'} It pays the rental, its fees and the HST, never the refundable deposit.</Text>
      </View></Appear>
      <Button label="Print or save the card" onPress={() => void save()} testID="gift-print-button" />
      <Button label="Add it to my account" variant="outline" onPress={() => open(`/account/gift-cards?code=${encodeURIComponent(g.code)}`)} />
    </Screen>
  );
}
