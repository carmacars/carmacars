import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { StartedPayment } from '@/shared';
import { money } from '@/logic/format';
import { openSite } from '@/native';
import { Busy, Button, H1, Notice, P, Screen, Small } from '@/ui/kit';

// Paying for the booking: the app shows what is due and opens the site's pay page, where the card goes into the payment
// provider's own form (Airwallex, REQ-741). REQ-689: the in-app Stripe sheet is removed; the card never touches the app.
export default function Pay() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api, config } = useApp();
  const router = useRouter();
  const start = useLoad<StartedPayment>(`pay:${number}`, () => api.call('trip.payStart', { params: { number } }));
  const p = start.data;

  if (start.loading) return <Busy label="Preparing your payment" />;
  if (!p) {
    // the server's own reason: sign first, add the licence first, already confirmed, nothing due
    const code = start.code;
    return (
      <Screen testID="pay-blocked">
        <Stack.Screen options={{ title: 'Pay' }} />
        <Notice tone={code === 'confirmed' ? 'ok' : 'warn'}>{start.error ?? 'Nothing to pay right now.'}</Notice>
        {code === 'unsigned' ? <Button label="Sign the agreement" onPress={() => router.replace(`/trip/${number}/sign` as never)} /> : null}
        {code === 'licence' || code === 'coverage' ? <Button label="Add your licence and selfie" onPress={() => router.replace(`/trip/${number}/verify` as never)} /> : null}
        {code === 'email_needed' ? <Button label="Add your email on carmacars.ca" onPress={() => void openSite(`/account/bookings/${number}/checkout`, config?.site_url)} /> : null}
        <Button label="Back to my trip" variant="outline" onPress={() => router.replace(`/trip/${number}` as never)} />
        <Button label="Try again" variant="ghost" onPress={start.reload} />
      </Screen>
    );
  }
  return (
    <Screen testID="pay">
      <Stack.Screen options={{ title: 'Pay' }} />
      <H1>{money(p.amountCents)}</H1>
      <P>Due now to confirm booking {number}. The refundable deposit is held on your card and released after the return.</P>
      {p.coverageNetwork ? <Notice tone="warn">Pay with your {p.coverageNetwork.label} credit card: it is the card whose rental coverage you chose.</Notice> : null}
      <Button label={`Pay ${money(p.amountCents)} on carmacars.ca`} onPress={() => void openSite(`/account/bookings/${number}/checkout#pay`, config?.site_url)} testID="pay-now" />
      <Small>Card details go straight to our payment provider. CarmaCars never sees your full card number.</Small>
    </Screen>
  );
}
