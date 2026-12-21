import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { Busy, Failed, Screen } from '@/ui/kit';
import { PageBlocks, PageHead } from '@/ui/page';
import { publicSlots } from '@/ui/public';
import { ChatButton, SiteFooter } from '@/ui/site';

// One deal (/deals/<slug>): the offer, its code and end date, the cars, and its questions (REQ-844).
export default function DealPage() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { api } = useApp();
  const doc = useLoad(`deal:${slug}`, () => api.call('content.deal', { params: { slug } }));
  if (doc.loading) return <Busy label="Loading the deal" />;
  if (!doc.data) return <Failed message={doc.error ?? 'This deal could not be loaded.'} onRetry={doc.reload} />;
  return (
    <>
    <Screen padded={false} onRefresh={doc.reload} refreshing={doc.refreshing} testID="deal">
      <Stack.Screen options={{ title: doc.data.title }} />
      <PageHead doc={doc.data} />
      <PageBlocks doc={doc.data} slots={publicSlots} />
      <SiteFooter />
    </Screen>
    <ChatButton />
    </>
  );
}
