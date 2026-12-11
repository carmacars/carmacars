import { Redirect } from 'expo-router';

// /owner/invoices is the invoices tab of Money now, as on the site (web app/owner/invoices/page.tsx, features/owner/menu.ts OWNER_MOVED).
export default function Moved() {
  return <Redirect href={'/owner/money?tab=invoices' as never} />;
}
