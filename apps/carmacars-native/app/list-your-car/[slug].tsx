import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { PageDoc } from '@/shared';
import { Busy, Failed, Screen } from '@/ui/kit';
import { navTitle, PageBlocks, PageHead } from '@/ui/page';
import { publicSlots } from '@/ui/public';
import { as } from '@/ui/owner-cars';

// The owner landing pages (/list-your-car/[slug], web features/chauffeur-owner/ChauffeurOwnerPage.tsx, the owner
// family: a need or a city), drawn from the blocks the server builds from the site's own page spec.
export default function OwnerLanding() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { api } = useApp();
  const doc = useLoad<PageDoc>(`owner.landing:${slug}`, () => as<PageDoc>(api.call('apply.landing', { params: { slug } })));
  if (doc.loading) return <><Stack.Screen options={{ title: '' }} /><Busy label="Loading" /></>;
  if (!doc.data) return <><Stack.Screen options={{ title: '' }} /><Failed message={doc.error ?? 'This page could not be loaded.'} onRetry={doc.reload} /></>;
  return (
    <Screen padded={false} onRefresh={doc.reload} refreshing={doc.refreshing} testID={`owner-landing-${slug}`}>
      <Stack.Screen options={{ title: navTitle(doc.data) }} />
      <PageHead doc={doc.data} />
      <PageBlocks doc={doc.data} slots={publicSlots} />
    </Screen>
  );
}
