import { Redirect } from 'expo-router';

// /owner/payouts is the payouts tab of Money now, as on the site (web app/owner/payouts/page.tsx, features/owner/menu.ts OWNER_MOVED).
export default function Moved() {
  return <Redirect href={'/owner/money?tab=payouts' as never} />;
}
