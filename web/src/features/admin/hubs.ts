// Page groups (r27, the owner on November 1, 2026: "There's way too many tabs at the moment and information is spread out
// too much", "We need less pages not more"). A group is one menu link and one row of tabs on top of each of its pages.
// A tab is either `?tab=<key>` on one address (pages that showed the same records from different angles, merged into one
// page; the old addresses redirect there) or a page of its own (separate tools on one subject, grouped; each keeps its
// address). The first tab is where the menu link goes.
export interface HubTab { href: string; label: string; /** staff portal: the functions that may open the page, space separated (the tab row shows a person only theirs) */ fns?: string }
/** A page group: one menu link and one row of tabs. `actions` (r27 consolidation, the owner on November 2, 2026: actions are
 *  buttons on their parent page, not menu items): pages that do one thing (Add a car, Rates for many cars), each a button on
 *  the group's pages; they belong to the group (the menu stays current on them, Ctrl+K finds them). */
export interface Hub { key: string; label: string; tabs: HubTab[]; actions?: HubTab[] }
/** A section (r27, second cut, the owner: "i think u can reduce staff menu links even further, along with admin"): one menu
 *  link for a whole area (Cars, People, Money...). Its items are page groups (by key) or single pages; on its pages a first
 *  row shows the items and, when the item is a group, a second row its tabs. At most five items (r27 consolidation). */
export interface Section { key: string; label: string; items: Array<string | HubTab> }

// r27 consolidation (the owner on November 2, 2026: "every admin area still lists too many sub-pages"): each area at most
// five pages in its row, related pages as tabs of one, actions as buttons. Before and after: docs/changes/2026-11-07-consolidation.md.
export const ADMIN_HUBS: Hub[] = [
  { key: 'payments', label: 'Payments', tabs: [
    { href: '/admin/money?tab=day', label: 'By day' }, { href: '/admin/money?tab=payments', label: 'All payments' }, { href: '/admin/money?tab=refunds', label: 'Refunds' },
    { href: '/admin/money?tab=disputes', label: 'Disputes' }, { href: '/admin/money-auto', label: 'Automatic releases' }, { href: '/admin/money?tab=reconciliation', label: 'Reconciliation' },
    { href: '/admin/money?tab=tips', label: 'Tips' },
    { href: '/admin/money?tab=gift', label: 'Gift cards' }] },
  // REQ-152 (Nov 28, the owner: "super overbuilt with very redundant pages"): the money held, its release decisions and the
  // hold countdowns were three of eleven Payments tabs; one group now (the same addresses)
  { key: 'deposits', label: 'Deposits', tabs: [{ href: '/admin/money?tab=deposits', label: 'Deposits' }, { href: '/admin/deposit-reviews', label: 'Deposit reviews' }, { href: '/admin/money?tab=countdowns', label: 'Countdowns' }] },
  { key: 'owner-money', label: 'Owner money', tabs: [
    { href: '/admin/owner-money?tab=invoices', label: 'Invoices' }, { href: '/admin/owner-money?tab=debits', label: 'Debits' },
    { href: '/admin/owner-money?tab=statements', label: 'Statements' }, { href: '/admin/owner-money?tab=run', label: 'This run' }, { href: '/admin/owner-money?tab=payouts', label: 'Payouts' }, { href: '/admin/owner-money?tab=terms', label: 'Terms' }] },
  { key: 'insurers', label: 'Insurers', tabs: [{ href: '/admin/insurance-replacements', label: 'Replacements' }, { href: '/admin/insurers?tab=rates', label: 'Rates' }, { href: '/admin/insurers?tab=invoices', label: 'Invoices' }] },
  // Company accounts and Staff pay were two pages of the Money row: one now
  // r49 (3480): the Finance dashboard (cash, money in and out, HST, receivables, the bank reconciliation) opens the group
  { key: 'company', label: 'Company', tabs: [{ href: '/admin/finance', label: 'Finance' }, { href: '/admin/reports', label: 'Monthly statements' }, { href: '/admin/money/model', label: 'Company model' }, { href: '/admin/expenses', label: 'Expenses' }, { href: '/admin/supplier-quotes', label: 'Supplier quotes' },
    { href: '/admin/money/commissions', label: 'Commissions' }, { href: '/admin/commission-requests', label: 'Commission requests' }, { href: '/admin/money/field-pay', label: 'Payroll' }, { href: '/admin/money/kickbacks', label: 'Kickbacks and repairs' }, { href: '/admin/money/earnings', label: 'Car earnings' }] },
  { key: 'problems', label: 'Damage and claims', tabs: [
    { href: '/admin/damages?tab=damage', label: 'Damage' }, { href: '/admin/damages?tab=incidents', label: 'Incidents' }, { href: '/admin/damages?tab=claims', label: 'Claims' }, { href: '/admin/company-claims', label: 'Our claims' }] },
  { key: 'logs', label: 'Logs', tabs: [
    { href: '/admin/logs?tab=emails', label: 'Emails' }, { href: '/admin/logs?tab=blocked', label: 'Blocked addresses' },
    { href: '/admin/logs?tab=changes', label: 'Changes' }, { href: '/admin/logs?tab=access', label: 'Data access' }, { href: '/admin/contact-blocks', label: 'Blocked contacts' },
    // REQ-453: how often each list filter is used
    { href: '/admin/filter-use', label: 'Filter use' }] },
  // r35 (0950): every lead in one place (renters, owners, partners), with the Sales team's numbers
  // REQ-152: the renters and their unanswered conversations; every lead and the Sales team's work is the Leads group
  // REQ-999 (6394): calls, texts and emails tied to no booking yet
  { key: 'renters', label: 'Renters', tabs: [{ href: '/admin/renters?tab=renters', label: 'Renters' }, { href: '/admin/unanswered', label: 'Unanswered' }, { href: '/admin/comms-unmatched', label: 'Unmatched' }] },
  // REQ-152: every lead in one group (All leads with its Lead type chips, the renter leads of the offers, forms and the game),
  // with the people who work them: the Sales team's numbers, the lead generators (5134), the flagged calls and texts (5137)
  { key: 'leads', label: 'Leads', tabs: [{ href: '/admin/sales-leads', label: 'All leads' }, { href: '/admin/renters?tab=leads', label: 'Renter leads' },
    { href: '/admin/sales-leads?tab=team', label: 'Sales team' }, { href: '/admin/lead-generators', label: 'Lead generators' }, { href: '/admin/call-flags', label: 'Call flags' }] },
  { key: 'vehicles', label: 'Vehicles', tabs: [
    { href: '/admin/vehicles', label: 'All cars' }, { href: '/admin/car-gaps', label: 'Missing details' }, { href: '/admin/vehicles/tracking', label: 'Fleet tracking' },
    // R50 hotfix 2 (5144): ownership permits uploaded in bulk, each filed on its car
    { href: '/admin/ownership-documents', label: 'Registrations' }],
    actions: [{ href: '/admin/vehicles/new', label: 'Add a car' }, { href: '/admin/vehicles/bulk-rates', label: 'Rates for many cars' }, { href: '/admin/vehicles/samples', label: 'Retire or delete' }, { href: '/admin/vehicles/import-photos', label: 'Import photos from Drive' }] },
  // R50 hotfix 2 (5185): Add old photos beside Check-in visits (Cars keeps five items)
  { key: 'visits', label: 'Check-in visits', tabs: [{ href: '/admin/check-ins', label: 'Check-in visits' }, { href: '/admin/old-photos', label: 'Add old photos' }] },
  // REQ-152: Calendar sync is a listing tool (the Turo and other calendars of a listing), as in the staff portal
  { key: 'listings', label: 'Listings', tabs: [{ href: '/admin/listings', label: 'Listings' }, { href: '/admin/similar-cars', label: 'Similar cars' }, { href: '/admin/calendar-sync', label: 'Calendar sync' },
    // REQ-743 (5740): the car views made in the Gemini app on the owner's subscription
    { href: '/admin/gemini-studio', label: 'Gemini studio' }] },
  // the owner: "People -> Owners (tabs: Applications, Owners, Owner forms, Paid and signed; Add a car for an owner as a button)"
  { key: 'owners', label: 'Owners', tabs: [
    { href: '/admin/applications', label: 'Applications' }, { href: '/admin/owners', label: 'Owners' }, { href: '/admin/owner-forms', label: 'Owner forms' },
    // REQ-152 (Nov 28): owner leads are All leads with the Owner chip (People > Renters > All leads); /admin/owners?view=leads redirects
    { href: '/admin/owners?view=checklist', label: 'Paid and signed' },
    // REQ-152: the owners onboarding a car by step sat in Marketing; it is the owners' next step after Applications (as staff have it)
    { href: '/admin/marketing/owner-pipeline', label: 'Owner pipeline' },
    // r48 (3262): merch kits to ship, upgrades to approve, credits
    { href: '/admin/owners/rewards', label: 'Owner rewards' }],
    actions: [{ href: '/admin/owners/add-car', label: 'Add a car for an owner' }] },
  // REQ-152: Investors was a page of its own in the People row; the people CarmaCars works with besides owners and renters
  { key: 'partners', label: 'Partners and investors', tabs: [{ href: '/admin/partners', label: 'Rental partners' }, { href: '/admin/referral-partners', label: 'Referral partners' }, { href: '/admin/investors', label: 'Investors' }] },
  // REQ-152: Team had twelve tabs. The staff and their work stay here; the meetings and the Academy are their own group;
  // Portals and view as and the demo portals (tools used rarely) are under Settings
  // REQ-990 (the co-owner edit 21): the Team group named as the co-owner asked: People (staff and roles), Onboarding (hiring), Schedule and tasks;
  // the documents are in Settings; the pay pages are in Money (Commissions, Payroll); the clocked hours, shift claims, KPIs and rewards follow
  { key: 'team', label: 'Team', tabs: [
    { href: '/admin/settings/staff', label: 'Staff and roles' }, { href: '/admin/hiring', label: 'Onboarding' },
    { href: '/admin/schedules', label: 'Schedule and tasks' },
    { href: '/admin/timesheet', label: 'Timesheet' }, { href: '/admin/shift-claims', label: 'Shift claims' }, { href: '/admin/kpis', label: 'KPIs' },
    { href: '/admin/staff/rewards', label: 'Staff rewards' }] },
  // the weekly townhall (1062), the weekly Admin call (5150) and the Academy
  // REQ-787 (6040): meetings with the team and owner leads, booked and held on the platform
  { key: 'meetings', label: 'Meetings and Academy', tabs: [{ href: '/admin/meetings', label: 'Meetings' }, { href: '/admin/townhall', label: 'Townhall' }, { href: '/admin/admin-call', label: 'Admin call' }, { href: '/admin/academy', label: 'Academy' }] },
  // Release 50 (4800): Site health: the staff's bug reports and the self-healing engine's escalations
  { key: 'health', label: 'Site health', tabs: [{ href: '/admin/bug-reports', label: 'Bug reports' }, { href: '/admin/self-healing', label: 'Self-healing' }, { href: '/admin/progress', label: 'Progress board' },
    // REQ-453 (Dec 12): Portals was a group of its own with rarely used pages; they are tabs of Site health now (Settings keeps four items)
    { href: '/admin/portals', label: 'Portals and view as' }, { href: '/admin/demo', label: 'Demo portals' }, { href: '/admin/agents', label: 'Agent desk' }, { href: '/admin/reply-channels', label: 'Reply channels' }] },
  // REQ-1339 (7552): any PDF sent for signature, first; CarmaCars's own documents beside it (REQ-738)
  { key: 'documents', label: 'Documents', tabs: [{ href: '/admin/send-to-sign', label: 'Send to sign' }, { href: '/admin/company-documents', label: 'Company documents' }] },
  { key: 'ads', label: 'Ads', tabs: [
    { href: '/admin/marketing/listings', label: 'Ad listings' }, { href: '/admin/marketing/ads', label: 'Posted ads' }, { href: '/admin/marketing/social', label: 'Social drafts' },
    // r48 (3263): the month of social posts, approved before anything is published
    { href: '/admin/marketing/calendar', label: 'Content calendar' }] },
  { key: 'channels', label: 'Channels', tabs: [{ href: '/admin/marketing/channels', label: 'Listing channels' }, { href: '/admin/marketing/report', label: 'Bookings by channel' },
    // REQ-682: the Growth operator's page (leads, the salespeople, each car's numbers)
    { href: '/admin/marketing/growth', label: 'Growth' }, { href: '/admin/marketing/cars-to-buy', label: 'Cars to buy' },
    // release 36: the events with a "Rent a car for" page
    { href: '/admin/marketing/events', label: 'Event pages' }, { href: '/admin/marketing/costs', label: 'Page costs' },
    // 1860: Search Console clicks against the goal, queries, pages and indexing
    { href: '/admin/marketing/seo', label: 'SEO' },
    // r41 (2520): the weekly email and the new car emails to everyone who gave us their email
    { href: '/admin/marketing/emails', label: 'Email campaigns' },
    // REQ-669 (5823): a promo for every holiday, sale and GTA event; REQ-665 (5825): backlinks and profiles, weekly
    { href: '/admin/marketing/promos', label: 'Promo calendar' }, { href: '/admin/marketing/presence', label: 'Web presence' },
    // REQ-1562 (8015): letters to the press, rental companies, car owners and body shops
    { href: '/admin/marketing/outreach', label: 'Outreach' }] }
];

// The staff portal's page groups (r27 audit, the owner: "Lots of the tabs under admin and under each staff account are
// redundant and can be merged"). Each tab names the functions whose pages they are (as the menu showed them before), so a
// person sees only the tabs they can open; each page keeps its address and its own check.
export const STAFF_HUBS: Hub[] = [
  // Finance's money (r27 consolidation, Admin's merged Payments): one page, a tab each
  { key: 'money', label: 'Money', tabs: [{ href: '/staff/money', label: 'To handle', fns: 'finance' },
    // r49 (3480): Admin's Finance dashboard, for the Finance role (the bank import and reconciliation are theirs)
    { href: '/staff/finance', label: 'Finance', fns: 'finance' }, { href: '/staff/money?tab=day', label: 'By day', fns: 'finance' },
    { href: '/staff/money?tab=payments', label: 'All payments', fns: 'finance' }, { href: '/staff/money?tab=refunds', label: 'Refunds', fns: 'finance' },
    { href: '/staff/money?tab=reconciliation', label: 'Reconciliation', fns: 'finance' },
    { href: '/staff/money?tab=gift', label: 'Gift cards', fns: 'finance' },
    { href: '/staff/money?tab=partners', label: 'Partner invoices', fns: 'finance' }, { href: '/staff/money?tab=kickbacks', label: 'Kickbacks and repairs', fns: 'finance' }, { href: '/staff/money?tab=earnings', label: 'Car earnings', fns: 'finance' },
    { href: '/staff/field-spending', label: 'Field spending', fns: 'finance' },
    // r50 hotfix 2 (5120): every rental an insurer pays for
    { href: '/staff/insurance-replacements', label: 'Insurance replacements', fns: 'finance' },
    // REQ-1187 (the owner card Dec 18 2026, Finance "7 links"): Deposits and Turo trips are payments, so they are tabs of Money
    { href: '/staff/money?tab=deposits', label: 'Deposits', fns: 'finance' }, { href: '/staff/deposit-reviews', label: 'Deposit reviews', fns: 'finance' }, { href: '/staff/money?tab=countdowns', label: 'Countdowns', fns: 'finance' },
    { href: '/staff/turo', label: 'Turo trips', fns: 'finance' }] },
  { key: 'owner-money', label: 'Owner money', tabs: [{ href: '/staff/owner-money?tab=invoices', label: 'Invoices', fns: 'finance' }, { href: '/staff/owner-money?tab=statements', label: 'Statements', fns: 'finance' }, { href: '/staff/owner-money?tab=run', label: 'This run', fns: 'finance' }, { href: '/staff/owner-money?tab=payouts', label: 'Payouts', fns: 'finance' }, { href: '/staff/owner-money?tab=terms', label: 'Terms', fns: 'finance' },
    // r35 part K (1061): the whole Partners section, as Admin has it
    { href: '/staff/partners', label: 'Rental partners', fns: 'finance' }, { href: '/staff/referral-partners', label: 'Referral partners', fns: 'finance' }] },
  // REQ-152: Chauffeur is a tab of Requests and offers, as in Admin (it was a page of its own in two sections)
  { key: 'requests', label: 'Requests and offers', tabs: [{ href: '/staff/requests', label: 'Requests and offers', fns: 'cs sales' },
    // REQ-1306: the customers in the shop: the customer tablet's requests, and starting the tablet
    { href: '/staff/in-person', label: 'In person', fns: 'cs sales' }, { href: '/staff/chauffeur', label: 'Chauffeur', fns: 'cs sales' },
    // REQ-1187 (the owner cards Dec 18 2026, customer service and Sales): visitors turn into requests, so Visitors is a tab here
    { href: '/staff/visitors', label: 'Visitors', fns: 'cs sales' }] },
  // REQ-152: every lead in one group; the renter leads (expired offers, contacts typed in forms, the game) were a "Leads" tab of Renters
  { key: 'leads', label: 'Leads', tabs: [{ href: '/staff/sales-leads', label: 'All leads', fns: 'sales' }, { href: '/staff/sales-leads?mine=1', label: 'Mine', fns: 'sales' }, { href: '/staff/game-leads', label: 'Renter leads', fns: 'sales' }] },
  // REQ-1187 (the owner card Dec 18 2026, customer service "6 links"): Renters and Leads are one Customers item
  { key: 'customers', label: 'Customers', tabs: [{ href: '/staff/unanswered', label: 'Unanswered', fns: 'cs' }, { href: '/staff/comms-unmatched', label: 'Unmatched', fns: 'cs' }, { href: '/staff/review-requests', label: 'Review requests', fns: 'cs' },
    { href: '/staff/sales-leads', label: 'All leads', fns: 'cs' }, { href: '/staff/sales-leads?mine=1', label: 'My leads', fns: 'cs' }, { href: '/staff/game-leads', label: 'Renter leads', fns: 'cs' }] },
  // REQ-1187 (the owner cards Dec 18 2026): one Cars item for customer service (Listings, Check-in visits, Owners) and Fleet
  // (Listings, Maintenance and expenses, Owners); each sees only their tabs
  { key: 'cars', label: 'Cars', tabs: [{ href: '/staff/listings', label: 'Listings', fns: 'cs fleet' }, { href: '/staff/car-gaps', label: 'Missing details', fns: 'fleet' }, { href: '/staff/owners', label: 'Owners', fns: 'cs fleet' },
    { href: '/staff/check-ins', label: 'Check-in visits', fns: 'cs' }, { href: '/staff/old-photos', label: 'Add old photos', fns: 'cs' },
    { href: '/staff/maintenance', label: 'Maintenance', fns: 'fleet' }, { href: '/staff/expenses', label: 'Expenses', fns: 'fleet' }, { href: '/staff/company-claims', label: 'Our claims', fns: 'fleet' },
    { href: '/staff/owner-pipeline', label: 'Owner pipeline', fns: 'cs fleet' }, { href: '/staff/owner-forms', label: 'Owner forms', fns: 'cs' }, { href: '/staff/government-forms', label: 'Government forms', fns: 'fleet' },
    { href: '/staff/similar-cars', label: 'Similar cars', fns: 'cs fleet' }, { href: '/staff/ownership-documents', label: 'Registrations', fns: 'cs fleet' },
    { href: '/staff/cars-to-buy', label: 'Cars to buy', fns: 'fleet' }, { href: '/staff/calendar-sync', label: 'Calendar sync', fns: 'fleet' }, { href: '/staff/addons', label: 'Add-ons', fns: 'fleet' }],
    actions: [{ href: '/staff/owners/add-car', label: 'Add a car for an owner', fns: 'cs fleet' }, { href: '/staff/listings/import-photos', label: 'Import photos from Drive', fns: 'cs fleet' }] },
  // REQ-1187: customer service and Fleet open owners from Cars; Sales and Growth keep Owners (the pipeline, the owners they found)
  { key: 'owners', label: 'Owners', tabs: [{ href: '/staff/owner-pipeline', label: 'Owner pipeline', fns: 'sales growth' },
    // r50 hotfix 2 (5134): the owners a lead generator found
    { href: '/staff/my-owner-leads', label: 'Owners I found', fns: 'sales' }] },
  // REQ-152: the fleet map is the field jobs' map (it was a menu link and a section page too)
  { key: 'field-jobs', label: 'Field jobs', tabs: [{ href: '/staff/fleet', label: 'Jobs', fns: 'fleet' }, { href: '/staff/fleet/map', label: 'Fleet map', fns: 'fleet' }, { href: '/staff/field-hours', label: 'Field hours', fns: 'fleet' }, { href: '/staff/past-trips', label: 'Unfinished check-outs', fns: 'fleet' }, { href: '/staff/fleet/calls', label: 'Calls and texts', fns: 'fleet' },
    // REQ-1187 (the owner card Dec 18 2026, Fleet "5 links"): Checks and Check-in visits are tabs of Field jobs
    { href: '/staff/checks', label: 'Daily checks', fns: 'fleet' }, { href: '/staff/reviews', label: 'Photo reviews', fns: 'fleet' }, { href: '/staff/deposit-reviews?view=fleet', label: 'Deposit reviews', fns: 'fleet' },
    { href: '/staff/check-ins', label: 'Check-in visits', fns: 'fleet' }, { href: '/staff/old-photos', label: 'Add old photos', fns: 'fleet' }] },
  // 5143: a car's maintenance and its expenses from receipts, one place for Fleet and Finance (five items a section)
  // REQ-1187: Fleet has them under Cars; Finance's Expenses item
  { key: 'car-costs', label: 'Expenses', tabs: [{ href: '/staff/expenses', label: 'Expenses', fns: 'finance' }, { href: '/staff/maintenance', label: 'Maintenance', fns: 'finance' }, { href: '/staff/company-claims', label: 'Our claims', fns: 'finance' }] },
  // r50 hotfix 2: the Academy and the demo portals are one Me item (a Me section has at most five items)
  // REQ-1339: Meetings and Townhall are one link, as in Admin, so Send to sign has a link of its own on Me. Growth opens the Townhall often: its own link (REQ-984)
  { key: 'staff-meetings', label: 'Meetings', tabs: [{ href: '/staff/meetings', label: 'Meetings', fns: 'cs fleet finance sales growth field' }, { href: '/staff/townhall', label: 'Townhall', fns: 'cs fleet finance sales field' }] },
  { key: 'learn', label: 'Academy', tabs: [{ href: '/staff/academy', label: 'Academy', fns: 'cs fleet finance sales growth field' }, { href: '/staff/demo', label: 'Demo portals', fns: 'cs fleet finance sales growth field' }] },
  { key: 'numbers', label: 'My numbers', tabs: [{ href: '/staff/scorecard', label: 'Scorecard', fns: 'cs fleet finance sales growth' }, { href: '/staff/my-sales', label: 'My sales', fns: 'cs fleet finance sales' },
    // r48 (3261): the staff member's own rewards
    { href: '/staff/rewards', label: 'My rewards', fns: 'cs fleet finance sales' },
    // r50 hotfix 2 (5135): the in-person salesperson's invite link and recruits
    { href: '/staff/recruits', label: 'My recruits', fns: 'sales' },
    { href: '/staff/sales-start', label: 'Do sales too', fns: 'finance' },
    // REQ-431: My team (add a salesperson under you, 6405; a manager's team, 5201) is a tab here, not a menu link of its own
    // (customer service had 11 links, over the 8 to 10 a role may have)
    { href: '/staff/team', label: 'My team', fns: 'cs fleet finance sales growth' }] },
  // 1061: the hours of the office staff
  { key: 'hours', label: 'Hours', tabs: [{ href: '/staff/hours', label: 'My hours', fns: 'cs fleet finance' }, { href: '/staff/schedule', label: 'Schedule', fns: 'cs fleet finance sales growth' },
    { href: '/staff/timesheet', label: 'Timesheet', fns: 'finance' }, { href: '/staff/payroll', label: 'Payroll', fns: 'finance' }] }
];

/** A person's page groups: only the tabs of the functions they hold, and only groups left with a tab. */
export function hubsFor(hubs: Hub[], fns: readonly string[]): Hub[] {
  const mine = (t: HubTab) => !t.fns || t.fns.split(' ').some((f) => fns.includes(f));
  return hubs.map((h) => ({ ...h, tabs: h.tabs.filter(mine), ...(h.actions ? { actions: h.actions.filter(mine) } : {}) })).filter((h) => h.tabs.length > 0);
}

const split = (href: string): [string, URLSearchParams] => { const [p = href, q = ''] = href.split('?'); return [p, new URLSearchParams(q)]; };

/** The group and tab of the page shown, or null. A tab with a query matches when the page has every one of its values; a
 *  page with no tab value shows its group's first tab of that address (the default tab). Detail pages show no tab row. */
export function hubOf(hubs: Hub[], path: string, query: string): { hub: Hub; tab: HubTab } | null {
  const here = new URLSearchParams(query);
  // REQ-152: one address can hold tabs of two groups (/admin/money: Payments and Deposits), so the best match of every group wins
  let first: { hub: Hub; tab: HubTab } | null = null;
  let best: { hub: Hub; tab: HubTab } | null = null; let n = -1;
  for (const hub of hubs) {
    for (const t of hub.tabs) {
      if (split(t.href)[0] !== path) continue;
      first ??= { hub, tab: t };
      const q = split(t.href)[1];
      const keys = [...q.keys()];
      if (keys.every((k) => here.get(k) === q.get(k)) && keys.length > n) { best = { hub, tab: t }; n = keys.length; }
    }
  }
  // no tab value matched (none, or one the page does not have): the address's default tab, its first
  return best ?? first;
}

/** A group's tabs and its action pages. */
export const pagesOf = (h: Hub): HubTab[] => [...h.tabs, ...(h.actions ?? [])];

/** The menu link of a group: its first tab, the group's name, and every address of the group (so the menu shows where you are). */
export function hubLink(hubs: Hub[], key: string): { href: string; label: string; also: string[] } {
  const h = hubs.find((x) => x.key === key);
  if (!h) throw new Error(`no page group ${key}`);
  return { href: h.tabs[0]!.href, label: h.label, also: [...new Set(pagesOf(h).map((t) => split(t.href)[0]!))] };
}

/** The tab key a merged page shows: the `tab` value when it is one of the page's tabs, else the first. */
export function tabOf<K extends string>(keys: readonly K[], v: string | string[] | undefined): K {
  const s = Array.isArray(v) ? v[0] : v;
  return (keys as readonly string[]).includes(s ?? '') ? (s as K) : keys[0]!;
}

/** Where an old address now lives: the new address with the tab, the old query kept (an old `tab` value mapped by `tabs`). */
export function movedTo(path: string, tab: string, sp: Record<string, string | string[] | undefined>, tabs: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  const old = typeof sp.tab === 'string' ? sp.tab : undefined;
  q.set('tab', (old && tabs[old]) || tab);
  for (const [k, v] of Object.entries(sp)) {
    if (k === 'tab' || v === undefined) continue;
    for (const x of Array.isArray(v) ? v : [v]) q.append(k, x);
  }
  return `${path}?${q.toString()}`;
}


// ---------------------------------------------------------------- sections (r27, second cut)
export const ADMIN_SECTIONS: Section[] = [
  { key: 'cars', label: 'Cars', items: ['vehicles', 'listings', { href: '/admin/field-jobs', label: 'Field jobs' }, { href: '/admin/maintenance', label: 'Maintenance' }, 'visits'] },
  { key: 'people', label: 'People', items: ['owners', 'renters', 'team', 'meetings', 'partners'] },
  // REQ-152: the leads and the Sales team's work open the area (they were three groups deep in People > Renters)
  { key: 'marketing', label: 'Sales and marketing', items: ['leads', { href: '/admin/marketing/marketplace', label: 'Marketplace' }, 'ads', 'channels', { href: '/admin/marketing/recruit', label: 'Owner recruitment' }] },
  // REQ-152: Insurers is the Insurance link of Bookings (REQ-145); it was in this row a second time
  { key: 'money', label: 'Money', items: ['payments', 'deposits', 'owner-money', { href: '/admin/tolls', label: 'Tolls and tickets' }, 'company'] },
  // REQ-152: settings and the tools used rarely, in one place
  { key: 'settings', label: 'Settings', items: [{ href: '/admin/settings', label: 'Settings' }, 'logs', 'health'] }
];

// The staff portal's sections: what each role does less often ("More ..."), Bookings and Me. Single pages name their
// functions like tabs do; a person sees only their items. At most five items a role (r27 consolidation).
const OFFICE = 'cs fleet finance sales';
export const STAFF_SECTIONS: Section[] = [
  { key: 'todo', label: 'To do', items: [{ href: '/staff', label: 'To do', fns: `${OFFICE} growth` }, { href: '/staff/messages', label: 'Messages', fns: `${OFFICE} growth` }, { href: '/staff/today', label: 'Today at a glance', fns: OFFICE }, { href: '/staff/agents', label: 'Ask an agent', fns: OFFICE }] },
  // REQ-152 (Nov 28): a role's section is its menu group (staff/nav.ts): every page of the role in at most seven links, by
  // the day's work, no "More" link and no page listed twice
  // REQ-1187 (the owner cards Dec 18 2026): customer service 6 links (To do, Requests, Customers, Cars, Bookings, Me), Sales 7,
  // Fleet 5 (To do, Field jobs, Cars, Bookings, Me), Finance 7 (To do, Money, Owner money, Tolls and tickets, Expenses, Bookings, Me)
  { key: 'cs', label: 'Customer service', items: ['requests', 'customers', 'cars'] },
  { key: 'sales', label: 'Sales', items: ['requests', 'leads', 'owners', { href: '/staff/marketing', label: 'Marketing', fns: 'sales' }] },
  // R50 hotfix 2 (5143, 5144): expenses from receipt photos with maintenance (Fleet and Finance), ownership permits on the Listings hub (Fleet and customer service)
  // REQ-152: Owners (Owners, Owner pipeline, Government forms) were Fleet's tabs with no link to them
  { key: 'fleet', label: 'Fleet', items: ['field-jobs', 'cars'] },
  // REQ-682: the Growth operator: its own page (leads, the salespeople, each car's numbers, the town hall and the Admin call),
  // the Marketing tab (ads, SEO, emails, social, the content calendar) and the owner pipeline
  { key: 'growth', label: 'Growth', items: [{ href: '/staff/growth', label: 'Growth', fns: 'growth' }, { href: '/staff/marketing', label: 'Marketing', fns: 'growth' }, { href: '/staff/cars-to-buy', label: 'Cars to buy', fns: 'growth' }, 'owners'] },
  { key: 'finance', label: 'Finance', items: ['money', 'owner-money', { href: '/staff/tolls', label: 'Tolls and tickets', fns: 'finance' }, 'car-costs'] },
  { key: 'bookings', label: 'Bookings', items: [{ href: '/staff/bookings', label: 'Bookings', fns: OFFICE }, { href: '/staff/handovers', label: 'Check-ins and check-outs', fns: 'cs fleet sales' }, { href: '/staff/calendar', label: 'Calendar', fns: OFFICE }, { href: '/staff/cars', label: 'Find a car', fns: OFFICE },
    { href: '/staff/renters', label: 'Find a renter', fns: 'cs fleet finance' }, { href: '/staff/card-coverage', label: 'Card coverage', fns: OFFICE }] },
  { key: 'me', label: 'Me', items: ['numbers', 'hours', 'staff-meetings', { href: '/staff/townhall', label: 'Townhall', fns: 'growth' }, 'learn', { href: '/staff/send-to-sign', label: 'Send to sign', fns: `${OFFICE} growth field` }, { href: '/staff/field/sales', label: 'My sales', fns: 'field' }, { href: '/staff/field/referrals', label: 'Referrals', fns: 'field' }, { href: '/staff/field/profile', label: 'Profile', fns: 'field' }, { href: '/staff/bug-reports', label: 'My bug reports', fns: `${OFFICE} growth` }] }
];

/** Actions that are buttons on a page, not menu items (r27 consolidation): each with its parent page. They stay one search away. */
export const STAFF_ACTIONS: Array<HubTab & { on: string }> = [
  { href: '/staff/offers/new', label: 'Send an offer', fns: 'cs sales', on: '/staff/requests' },
  { href: '/staff/quotes/new', label: 'New quote', fns: OFFICE, on: '/staff/requests' },
  { href: '/staff/bookings/new', label: 'Add a rental', fns: OFFICE, on: '/staff/bookings' },
  // r50 hotfix 2 (5120): customer service enters and follows insurance replacements from Bookings
  { href: '/staff/insurance-replacements', label: 'Insurance replacements', fns: 'cs finance sales', on: '/staff/bookings' },
  // r35 part X: a problem is reported from the Add button on Today; adding a rental is on the Sales tab
  { href: '/staff/field/rentals/new', label: 'Add a rental', fns: 'field', on: '/staff/field/sales' }
];

const holds = (fns: string | undefined, held: readonly string[]) => !fns || fns.split(' ').some((f) => held.includes(f));

/** A person's sections: their single pages and their (already filtered) page groups; sections left empty go. */
export function sectionsFor(sections: Section[], hubs: Hub[], held: readonly string[], drop: (href: string) => boolean = () => false): Section[] {
  const keys = new Set(hubs.map((h) => h.key));
  return sections.map((s) => ({ ...s, items: s.items.filter((i) => (typeof i === 'string' ? keys.has(i) : holds(i.fns, held) && !drop(i.href))) })).filter((s) => s.items.length > 0);
}

export interface SectionItem { key: string; label: string; href: string; paths: string[]; hub: Hub | null }
/** A section's items with their first page and every address under them. A group with one page shows that page's name. */
export function sectionItems(s: Section, hubs: Hub[]): SectionItem[] {
  return s.items.flatMap((i) => {
    if (typeof i !== 'string') return [{ key: i.href, label: i.label, href: i.href, paths: [split(i.href)[0]!], hub: null }];
    const h = hubs.find((x) => x.key === i);
    if (!h || !h.tabs.length) return [];
    return [{ key: h.key, label: h.tabs.length === 1 ? h.tabs[0]!.label : h.label, href: h.tabs[0]!.href, paths: [...new Set(pagesOf(h).map((t) => split(t.href)[0]!))], hub: h.tabs.length > 1 ? h : null }];
  });
}

/** The menu link of a section: its first item (or the first not already a link of its own), its name, every address in it. */
export function sectionLink(sections: Section[], hubs: Hub[], key: string, label?: string, skip: string[] = []): { href: string; label: string; also: string[] } | null {
  const s = sections.find((x) => x.key === key);
  if (!s) return null;
  const items = sectionItems(s, hubs);
  if (!items.length) return null;
  // the first page of the section that is not a link of its own (a group's next tab when its first one is)
  const pages = s.items.flatMap((i) => (typeof i === 'string' ? (hubs.find((h) => h.key === i)?.tabs ?? []).map((t) => t.href) : [i.href]));
  const href = pages.find((h) => !skip.includes(h)) ?? items[0]!.href;
  return { href, label: label ?? s.label, also: [...new Set(items.flatMap((i) => i.paths))] };
}

/** Where the page shown sits: its section (the first that holds it) with the current item, and its page group and tab. */
export function placeOf(sections: Section[], hubs: Hub[], path: string, query: string): { section: { label: string; items: SectionItem[]; current: SectionItem } | null; hub: { hub: Hub; tab: HubTab } | null } {
  const at = hubOf(hubs, path, query);
  // the section of the page's group first (REQ-152: /admin/renters?tab=leads is in Leads, not Renters), then by address
  const found = (pick: (i: SectionItem) => boolean) => {
    for (const s of sections) {
      const items = sectionItems(s, hubs);
      const current = items.find(pick);
      if (current) return { section: items.length > 1 ? { label: s.label, items, current } : null, hub: at };
    }
    return null;
  };
  // a page group outside every section (Damage and claims, Insurers) shows only its tabs
  if (at) return found((i) => i.key === at.hub.key) ?? { section: null, hub: at };
  return found((i) => i.paths.includes(path)) ?? { section: null, hub: at };
}
