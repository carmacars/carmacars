import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { Busy, Failed, Screen } from '@/ui/kit';
import { PageBlocks, PageHead } from '@/ui/page';
import { publicSlots } from '@/ui/public';
import { ChatButton, SiteFooter } from '@/ui/site';

// A public page of the site (how it works, FAQ, contact, about, requirements, delivery, list your car, deals, airports,
// careers, guides, terms, privacy, cancellation), drawn natively from its blocks (REQ-844).
export default function InfoPage() {
  const { page } = useLocalSearchParams<{ page: string }>();
  const { api } = useApp();
  const doc = useLoad(`content:${page}`, () => api.call('content', { params: { page } }));
  if (doc.loading) return <Busy label="Loading" />;
  if (!doc.data) return <Failed message={doc.error ?? 'This page could not be loaded.'} onRetry={doc.reload} />;
  return (
    <>
    <Screen padded={false} onRefresh={doc.reload} refreshing={doc.refreshing} testID={`info-${page}`}>
      <Stack.Screen options={{ title: doc.data.title }} />
      <PageHead doc={doc.data} />
      <PageBlocks doc={doc.data} slots={publicSlots} />
      <SiteFooter />
    </Screen>
    <ChatButton />
    </>
  );
}
