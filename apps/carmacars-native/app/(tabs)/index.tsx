import { Redirect } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { tabsFor } from '@/logic/roles';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import { Busy, Failed, Screen } from '@/ui/kit';
import { PageScreen } from '@/ui/page';
import { publicSlots } from '@/ui/public';

// Home: the website's home page, section by section (REQ-844): the hero and search, the short version, the car rail,
// how it works, delivery, what you need, coverage, the owner band, reviews, questions and the closing call.
// A person whose tabs have no Home (Admin, staff, owners) goes to their own first tab: "Home" and "Go to my home" on a
// page opened from an alert left them on the public site with no tab chosen (REQ-1323).
export default function Home() {
  const { me } = useApp();
  const tabs = tabsFor(me?.roles ?? null, useChosenPortal(me?.user.id));
  return tabs.includes('home') ? <Site /> : <Redirect href={`/${tabs[0]!}` as never} />;
}
function Site() {
  const { api } = useApp();
  const doc = useLoad('content:home', () => api.call('content', { params: { page: 'home' } }));
  if (doc.loading) return <Screen grouped><Busy label="Loading" shape="cards" rows={2} /></Screen>;
  if (!doc.data) return <Failed message={doc.error ?? 'The home page could not be loaded.'} onRetry={doc.reload} />;
  return (
    <PageScreen doc={doc.data} slots={publicSlots} onRefresh={doc.reload} refreshing={doc.refreshing} testID="home" />
  );
}
