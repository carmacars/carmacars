import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { Busy, Failed } from '@/ui/kit';
import { navTitle, PageMissing, PageScreen } from '@/ui/page';
import { publicSlots } from '@/ui/public';

// One deal (/deals/<slug>): the offer, its code and end date, the cars, and its questions (REQ-844).
export default function DealPage() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { api } = useApp();
  const doc = useLoad(`deal:${slug}`, () => api.call('content.deal', { params: { slug } }));
  if (doc.loading) return <Busy label="Loading the deal" />;
  // a deal that has ended is the site's 404, as on the website
  if (!doc.data) return doc.code === 'not_found' ? <PageMissing /> : <Failed message={doc.error ?? 'This deal could not be loaded.'} onRetry={doc.reload} />;
  return (
    <>
      <Stack.Screen options={{ title: navTitle(doc.data) }} />
      <PageScreen doc={doc.data} slots={publicSlots} onRefresh={doc.reload} refreshing={doc.refreshing} testID="deal" />
    </>
  );
}
