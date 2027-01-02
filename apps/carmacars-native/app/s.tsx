import { useLocalSearchParams } from 'expo-router';
import { useHoldsScreen } from '@/push/busy';
import { isAskPage } from '@/logic/ask-open';
import { PortalPage } from '@/ui/screen/portal-page';

// REQ-842: any portal page of the website (staff, Admin, owner, investor, account), drawn natively from the page itself
// (src/ui/screen/portal-page.tsx). Filters, tabs and searches open the same screen with the new query in place; other
// pages open as new screens; pull down to load again.
export default function PortalScreen() {
  const { path: raw } = useLocalSearchParams<{ path: string }>();
  const path = typeof raw === 'string' && raw.startsWith('/') ? raw : '/staff';
  useHoldsScreen(isAskPage(path));
  return <PortalPage path={path} />;
}
