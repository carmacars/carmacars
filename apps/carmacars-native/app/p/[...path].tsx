import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { Busy, Failed, Screen } from '@/ui/kit';
import { navTitle, PageMissing, PageScreen } from '@/ui/page';
import { publicSlots } from '@/ui/public';

// REQ-844: any public page of the site by its path (SEO families: car rental by type and place, airports, makes,
// events, services, guides and the rest), drawn natively from its blocks. /p/car-rental/suv is the site's /car-rental/suv.
export default function PathPage() {
  const { path, ...rest } = useLocalSearchParams<{ path: string[] | string } & Record<string, string | string[]>>();
  // the link's query (?vehicle=, ?from=, ?src=) goes with the path, as the site's page reads it
  const q = new URLSearchParams(Object.entries(rest).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).filter(Boolean).map((x) => [k, String(x)] as [string, string]))).toString();
  const site = '/' + (Array.isArray(path) ? path.join('/') : path ?? '') + (q ? `?${q}` : '');
  const { api } = useApp();
  const doc = useLoad(`page:${site}`, () => api.call('content.path', { query: { path: site } }));
  if (doc.loading) return <Screen grouped><Busy label="Loading" /></Screen>;
  if (!doc.data) return doc.code === 'not_found' ? <PageMissing /> : <Failed message={doc.error ?? 'This page could not be loaded.'} onRetry={doc.reload} />;
  return (
    <>
      <Stack.Screen options={{ title: navTitle(doc.data) }} />
      <PageScreen doc={doc.data} slots={publicSlots} onRefresh={doc.reload} refreshing={doc.refreshing} testID="path-page" />
    </>
  );
}
