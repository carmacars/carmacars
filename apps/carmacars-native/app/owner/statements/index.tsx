import { Redirect } from 'expo-router';

// /owner/statements is the statements tab of Money now, as on the site (web app/owner/statements/page.tsx, features/owner/menu.ts OWNER_MOVED).
export default function Moved() {
  return <Redirect href={'/owner/money?tab=statements' as never} />;
}
