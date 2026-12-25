import { Stack, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { space } from '@/theme';
import { Busy, Failed, Notice, Screen, Small } from '@/ui/kit';
import { ADD_CARS, as, CARS, LinkText } from '@/ui/owner-cars';
// build once (REQ-791): the same list of VINs every portal draws (web features/onboarding/VinList.tsx)
import { VinList } from '@/ui/clients/fleet/VinList';

// Cars > Add cars (/owner/vehicles/add, web app/owner/vehicles/add/page.tsx): several cars at once from their VINs; one car
// with its photos and details is the application. A partner has no cars to add (the site sends them back to Cars).
export default function AddCars() {
  const { api, open } = useApp();
  const router = useRouter();
  const p = useLoad<{ ownerId: string; fleet: boolean; partner: boolean }>('owner.addPage', () => as(api.call('owner.addPage')));
  if (p.loading) return <><Stack.Screen options={{ title: ADD_CARS.title }} /><Screen grouped><Busy label="Loading" /></Screen></>;
  if (!p.data) return <><Stack.Screen options={{ title: ADD_CARS.title }} /><Failed message={p.error ?? 'This page could not be loaded.'} onRetry={p.reload} /></>;
  const { ownerId, fleet, partner } = p.data;
  return (
    <Screen grouped onRefresh={p.reload} refreshing={p.refreshing} testID="owner-add-cars">
      <Stack.Screen options={{ title: ADD_CARS.title }} />
      <Small style={{ marginBottom: space.md }}>{ADD_CARS.purpose}</Small>
      {partner ? <Notice>{CARS.partnerNoCars}</Notice> : (
        <>
          <VinList p={{ ownerId, viewer: 'owner', refresh: ['/owner/vehicles', '/owner'], fleet, done: ADD_CARS.done }} ctx={{ open, reload: p.reload, path: '/owner/vehicles/add' }} />
          <LinkText label={ADD_CARS.one} onPress={() => router.push('/list-your-car/apply' as never)} />
        </>
      )}
    </Screen>
  );
}
