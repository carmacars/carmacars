// REQ-1003 (owner, Dec 12: "enable a quick switcher and a dummy checker for looking at the dummy portals for the other
// types of portals like owners and renters, and also make sure that we can switch into a not signed in account so we can
// see what it looks like publicly very easily"): the Admin's quick switcher, on the website (Admin top bar, "Preview as")
// and in the app (More > Preview as). One tap opens a demo account's portal read only ("view as", src/server/view-as.ts),
// one tap goes back. Demo accounts only, never a real person: the live verification's test accounts (users.is_test,
// verify-*@carmacars.ca, no money or records, no email ever sent) and the seed's sample owner. Pure, no imports: the
// app reads it through src/shared.ts.

export type DemoKey = 'renter' | 'sales' | 'cs' | 'finance' | 'fleet' | 'field' | 'owner' | 'investor' | 'public';
export type DemoPortal = 'account' | 'owner' | 'va' | 'field' | 'investor';
export interface Demo {
  key: DemoKey; label: string; hint: string;
  /** a demo account's portal, read only: the first of these addresses that has the portal */
  as?: { portal: DemoPortal; fn: 'finance' | 'fleet' | 'cs' | 'sales' | null; emails: readonly string[] };
  /** a page that needs no account (the public site, signed out) */
  path?: string;
}

export const DEMOS: readonly Demo[] = [
  { key: 'renter', label: 'Renter', hint: 'My bookings, trips and account', as: { portal: 'account', fn: null, emails: ['verify-signin@carmacars.ca'] } },
  { key: 'sales', label: 'Sales staff', hint: 'Leads, offers and calls', as: { portal: 'va', fn: 'sales', emails: ['verify-va-sales@carmacars.ca'] } },
  { key: 'cs', label: 'Customer service', hint: 'Chats, bookings and changes', as: { portal: 'va', fn: 'cs', emails: ['verify-va-cs@carmacars.ca'] } },
  { key: 'finance', label: 'Finance', hint: 'Payments, deposits and invoices', as: { portal: 'va', fn: 'finance', emails: ['verify-va-finance@carmacars.ca'] } },
  { key: 'fleet', label: 'Fleet', hint: 'Cars, photos and service', as: { portal: 'va', fn: 'fleet', emails: ['verify-va-fleet@carmacars.ca'] } },
  { key: 'field', label: 'Field staff', hint: 'Pickups, returns and jobs', as: { portal: 'field', fn: null, emails: ['verify-field@carmacars.ca'] } },
  { key: 'owner', label: 'Car owner', hint: 'Cars, earnings and statements', as: { portal: 'owner', fn: null, emails: ['sample.owner@example.test', 'verify-owner@carmacars.ca'] } },
  { key: 'investor', label: 'Investor', hint: 'Returns and documents', as: { portal: 'investor', fn: null, emails: ['verify-investor@carmacars.ca'] } },
  { key: 'public', label: 'Signed out', hint: 'The site and app as a visitor sees them', path: '/' }
];

export const demoOf = (key: string): Demo | undefined => DEMOS.find((d) => d.key === key);
const DEMO_EMAILS = new Set(DEMOS.flatMap((d) => d.as?.emails ?? []));
/** REQ-1253: the one read made with the demo account's own id besides view-as.ts READS: the state of the Rewards game (without
 *  it every Rewards page in a preview had no game). Demo accounts only: for a real person the same call also moves points
 *  they have waiting, so it stays refused. A play is never allowed: the preview draws a practice game (game-model.ts). */
export const demoGameRead = (email: string, fn: string, args: Record<string, unknown>): boolean =>
  fn === 'server_rewards_game' && args.p_action === 'state' && DEMO_EMAILS.has(email.toLowerCase());
/** The short line on the preview banner. */
export const previewLine = (label: string) => `Previewing as ${label}. Read only.`;
