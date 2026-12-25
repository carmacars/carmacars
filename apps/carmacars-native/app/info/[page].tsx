import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { Busy, Failed, Screen } from '@/ui/kit';
import { navTitle, PageScreen } from '@/ui/page';
import { publicSlots } from '@/ui/public';

// A public page of the site (how it works, FAQ, contact, about, requirements, delivery, list your car, deals, airports,
// careers, guides, terms, privacy, cancellation), drawn natively from its blocks (REQ-844).
export default function InfoPage() {
  const { page } = useLocalSearchParams<{ page: string }>();
  const { api } = useApp();
  const doc = useLoad(`content:${page}`, () => api.call('content', { params: { page } }));
  if (doc.loading) return <Screen grouped><Busy label="Loading" /></Screen>;
  if (!doc.data) return <Failed message={doc.error ?? 'This page could not be loaded.'} onRetry={doc.reload} />;
  return (
    <>
      <Stack.Screen options={{ title: navTitle(doc.data) }} />
      <PageScreen doc={doc.data} slots={publicSlots} onRefresh={doc.reload} refreshing={doc.refreshing} testID={`info-${page}`} />
    </>
  );
}
