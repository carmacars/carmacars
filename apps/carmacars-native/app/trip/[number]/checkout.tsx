import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { Busy, Failed, Screen } from '@/ui/kit';

// "Return the car yourself" (the site's /account/bookings/[number]/returned): the booking's return link, whose page
// says what applies now (the form, the report already sent, or nothing to report while the car is not out).
export default function SelfReturn() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api } = useApp();
  const router = useRouter();
  const r = useLoad<{ token: string }>(`renter.returnLink:${number}`, () => api.call('renter.returnLink', { params: { number } }));
  const token = r.data?.token;
  useEffect(() => { if (token) router.replace(`/link/returned/${token}` as never); }, [token, router]);
  if (!r.loading && !r.data) return <Failed message={r.error ?? 'Not found.'} onRetry={r.reload} />;
  return <Screen grouped><Busy label="Opening the return" /></Screen>;
}
