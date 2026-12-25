import { useApp, useLoad } from '@/app-state';
import { Busy, Failed, Screen } from '@/ui/kit';
import { PageScreen } from '@/ui/page';
import { publicSlots } from '@/ui/public';

// Home: the website's home page, section by section (REQ-844): the hero and search, the short version, the car rail,
// how it works, delivery, what you need, coverage, the owner band, reviews, questions and the closing call.
export default function Home() {
  const { api } = useApp();
  const doc = useLoad('content:home', () => api.call('content', { params: { page: 'home' } }));
  if (doc.loading) return <Screen grouped><Busy label="Loading" shape="cards" rows={2} /></Screen>;
  if (!doc.data) return <Failed message={doc.error ?? 'The home page could not be loaded.'} onRetry={doc.reload} />;
  return (
    <PageScreen doc={doc.data} slots={publicSlots} onRefresh={doc.reload} refreshing={doc.refreshing} testID="home" />
  );
}
