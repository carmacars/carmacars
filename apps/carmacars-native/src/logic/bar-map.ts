// REQ-1323 (the owner, Dec 25: "many different pages will require different kinds of buttons on the headers", "Call button should
// live on header shouldn't it?"): which buttons the bar at the top of each screen has. Every screen of the app and every
// portal page is named here once; bar-map.test.ts fails when one is missing. The buttons themselves (their words, symbols and
// what they do) are in ui/bar-items.tsx; a button a page or a person does not have (no phone number, not signed in) is left
// out and the next one takes its place. No imports.
export type BarKey =
  /** the dialer for staff, CarmaCars for everyone else */ 'call' | /** the person this page is about, through the CarmaCars line */ 'callthem' | /** a text or a message to that person, or to us */ 'message'
  | 'create' | 'compose' | /** the page's own main button */ 'primary' | /** the page's other buttons */ 'page' | 'search' | 'filter' | 'sort' | 'dates' | 'alerts' | 'chat' | 'account'
  | 'share' | 'save' | 'saved' | 'add' | 'directions' | 'documents' | 'incident' | 'assistant' | 'guide' | 'bug';
export interface BarPlan { /** at the left of a tab, where an opened page has Back */ lead?: BarKey[]; /** in sight, the most used first */ main: BarKey[]; /** in the menu; what does not fit in sight goes here too */ more?: BarKey[]; /** more buttons in sight than usual (a page whose bar has no title yet) */ room?: number }

/** How many buttons stand in sight at the right, beside the menu. */
export const IN_SIGHT = { tab: 3, page: 2 } as const;
/** Never in the menu (the owner, Dec 25): with too little room another button goes there. */
export const ALWAYS_SEEN: BarKey[] = ['call', 'callthem'];

const STAFF: BarKey[] = ['page', 'alerts', 'search', 'assistant', 'guide', 'bug'];
const US: BarKey[] = ['message', 'search'];

/** The kinds of portal page (Admin, staff, field; the website's own pages drawn natively). */
const PORTAL_PLANS = {
  work: { main: ['search', 'call', 'create'], more: STAFF },
  today: { main: ['call', 'create'], more: STAFF },
  bookings: { main: ['call', 'filter', 'create'], more: STAFF },
  messages: { main: ['call', 'compose'], more: STAFF },
  leads: { main: ['call', 'filter', 'create'], more: STAFF },
  cars: { main: ['call', 'primary', 'create'], more: STAFF },
  list: { main: ['call', 'primary', 'create'], more: STAFF },
  person: { main: ['callthem', 'message', 'primary'], more: ['page', 'create', 'alerts', 'search', 'assistant', 'guide', 'bug'] },
  record: { main: ['callthem', 'primary', 'message', 'call'], more: STAFF },
  form: { main: ['call'], more: ['page', 'assistant', 'guide', 'alerts', 'bug'] },
  settings: { main: ['call', 'search'], more: ['page', 'alerts', 'assistant', 'guide', 'bug'] },
  reading: { main: ['call', 'search'], more: ['page', 'alerts', 'assistant', 'bug'] },
  // a document being signed, a live call or a practice run: nothing that leads away from it
  signing: { main: [], more: ['bug'] },
  renter: { main: ['call', 'message'], more: ['page', 'search'] },
  owner: { main: ['call', 'message'], more: ['page', 'search'] },
  investor: { main: ['call'], more: ['page', 'message'] },
  plain: { main: [] }
} satisfies Record<string, BarPlan>;
export type PortalKind = keyof typeof PORTAL_PLANS;
export const PORTAL_PAGES: Record<PortalKind, string> = {
  work: `
    admin staff`,
  today: `
    staff/field`,
  bookings: `
    admin/bookings staff/bookings`,
  messages: `
    admin/inbox admin/messages staff/inbox staff/messages`,
  leads: `
    admin/leads admin/sales-leads staff/leads staff/sales-leads`,
  cars: `
    admin/listings admin/vehicles staff/cars staff/fleet staff/listings`,
  list: `
    admin/car-gaps admin/send-to-sign admin/supplier-quotes staff/car-gaps staff/send-to-sign
    admin/ask admin/marketing/outreach staff/ask staff/field/ask
    admin/admin-call admin/agents admin/alerts admin/applications admin/audit admin/bookings/past-trips admin/bug-reports admin/calendar
    admin/calendar-sync admin/call-flags admin/chat admin/chauffeur admin/check-ins admin/commission-requests admin/comms-unmatched admin/company-claims
    admin/company-documents admin/contact-blocks admin/damages admin/debits admin/deposit-reviews admin/expenses admin/field-jobs admin/field-jobs/plan
    admin/filter-use admin/finance admin/gemini-studio admin/handovers admin/hiring admin/in-person admin/incidents admin/insurance-replacements
    admin/insurer-invoices admin/insurers admin/investors admin/investors/deck admin/investors/documents admin/invoices admin/kpis admin/lead-generators
    admin/live admin/live-map admin/live/history admin/live/signals admin/logs admin/maintenance admin/marketing admin/marketing/ads
    admin/marketing/calendar admin/marketing/cars-to-buy admin/marketing/channels admin/marketing/costs admin/marketing/emails admin/marketing/events
    admin/marketing/growth admin/marketing/listings admin/marketing/marketplace admin/marketing/outreach admin/marketing/owner-pipeline admin/marketing/presence
    admin/marketing/promos admin/marketing/recruit admin/marketing/report admin/marketing/seo admin/marketing/social admin/meetings admin/money
    admin/money/commissions admin/money/earnings admin/money/field-pay admin/money/kickbacks admin/money/model admin/overview admin/owner-forms
    admin/owner-money admin/owners admin/owners/rewards admin/ownership-documents admin/partners admin/payments admin/payouts admin/portals admin/progress
    admin/money-auto admin/reconciliation admin/referral-partners admin/renters admin/reports admin/requests admin/reviews admin/schedules admin/search admin/self-healing
    admin/shift-claims admin/similar-cars admin/staff admin/staff/rewards admin/statements admin/tasks admin/timesheet admin/tolls admin/tolls/profiles
    admin/townhall admin/unanswered admin/vehicles/samples admin/vehicles/tracking admin/visitors staff/addons staff/agents staff/alerts staff/bug-reports
    staff/calendar staff/calendar-sync staff/cars-to-buy staff/chat staff/chauffeur staff/check-ins staff/checks staff/comms-unmatched
    staff/company-claims staff/deposit-reviews staff/expenses staff/field-hours staff/field-spending staff/field/check-ins staff/field/check-in staff/field/help
    staff/field/hours staff/field/map staff/field/now staff/field/pay staff/field/profile staff/field/referrals staff/field/rewards staff/field/sales
    staff/field/shifts staff/finance staff/fleet/calls staff/fleet/map staff/fleet/plan staff/game-leads staff/government-forms staff/growth
    staff/handovers staff/hours staff/in-person staff/insurance-replacements staff/live staff/maintenance staff/marketing staff/marketing/calendar
    staff/marketing/emails staff/marketing/presence staff/marketing/promos staff/marketing/seo staff/marketplace staff/meetings staff/money
    staff/my-owner-leads staff/my-pay staff/my-sales staff/owner-forms staff/owner-leads staff/owner-money staff/owner-pipeline staff/owners
    staff/ownership-documents staff/partners staff/past-trips staff/payments staff/payroll staff/reconciliation staff/recruits staff/referral-partners
    staff/renters staff/requests staff/review-requests staff/reviews staff/rewards staff/sales-start staff/schedule staff/scorecard staff/search
    staff/similar-cars staff/team staff/team/commission staff/timesheet staff/today staff/tolls staff/tolls/profiles staff/townhall staff/turo
    staff/unanswered staff/visitors`,
  person: `
    admin/applications/[id] admin/bookings/[number] admin/bookings/[number]/accident-card admin/bookings/[number]/deposit-review
    admin/bookings/[number]/handover/[job] admin/bookings/[number]/report admin/bookings/[number]/rideshare admin/check-ins/[id] admin/damages/[id]
    admin/hiring/[id] admin/incidents/[id] admin/insurance-replacements/[number] admin/insurers/[id] admin/investors/[id] admin/marketing/recruit/[id]
    admin/meetings/[id] admin/owners/[id] admin/partners/[id] admin/referral-partners/[id] admin/renters/[id] admin/sales-leads/[id] admin/staff/[id]
    staff/bookings/[number] staff/bookings/[number]/accident-card staff/bookings/[number]/deposit-review staff/bookings/[number]/handover/[job]
    staff/bookings/[number]/report staff/bookings/[number]/rideshare staff/check-ins/[id] staff/field/check-ins/[id] staff/field/help/[number]
    staff/field/jobs/[id] staff/insurance-replacements/[number] staff/meetings/[id] staff/owners/[id] staff/partners/[id] staff/referral-partners/[id]
    staff/review/[number] staff/sales-leads/[id] staff/team/[id] staff/verify/[number]`,
  record: `
    admin/send-to-sign/[id] staff/send-to-sign/[id]
    admin/bug-reports/[id] admin/company-documents/[id] admin/government-forms/[id] admin/invoices/[number] admin/listings/[id] admin/live/history/[id]
    admin/staff/[id]/sales admin/staff/[id]/scorecard admin/statements/[id] admin/tolls/[id] admin/vehicles/[id] staff/government-forms/[id]
    staff/listings/[id] staff/tasks/[id] staff/tolls/[id] staff/vehicles/[id]`,
  form: `
    admin/ask staff/ask staff/field/ask admin/bookings/new admin/handovers/bulk admin/insurance-replacements/new admin/invoices/new admin/offers/new admin/old-photos admin/owners/add-car
    admin/tolls/import admin/tolls/new admin/tolls/read admin/tolls/read/[id] admin/vehicles/bulk-rates admin/vehicles/import-photos
    admin/vehicles/incident-cards admin/vehicles/new staff/bookings/new staff/field/camera staff/field/old-photos staff/field/photos
    staff/field/rentals/new staff/field/report staff/handovers/bulk staff/insurance-replacements/new staff/listings/import-photos staff/offers/new
    staff/old-photos staff/owners/add-car staff/quotes/new staff/tolls/read staff/tolls/read/[id] staff/vehicles/incident-cards`,
  settings: `
    admin/reply-channels admin/settings admin/settings/[section] admin/settings/call-helper admin/settings/coverage-affiliate admin/settings/guides
    admin/settings/guides/[portal] admin/settings/incorporation-referral admin/settings/meta-publishing admin/settings/notifications
    admin/settings/partners admin/settings/partners/[id] admin/settings/profile admin/settings/rewards admin/settings/terms admin/settings/usage
    staff/call-check staff/card-coverage staff/profile`,
  reading: `
    admin/academy admin/academy/learn admin/academy/learn/[path]/[section] admin/academy/sections/[id] admin/academy/staff/[id] admin/demo
    admin/demo/owner admin/demo/renter admin/guide admin/guide/[portal] admin/style-guide staff/academy staff/academy/[path]/[section] staff/demo
    staff/demo/owner staff/demo/renter staff/field/guide staff/field/training staff/guide staff/guide/renter staff/sign staff/welcome`,
  signing: `
    account/bookings/[number]/sign admin/academy/learn/practice/[run] admin/admin-call/live admin/bookings/[number]/sign-now admin/hiring/[id]/call
    admin/no-access admin/townhall/live investor/sign investor/sign/[id] owner/documents/form-c/[vehicle] owner/documents/form-d
    owner/documents/forms/[id]/official owner/documents/screen/[code] owner/partner-agreement owner/referral-agreement/[id] owner/sign
    owner/sign/forms/[vehicle] owner/sign/schedule/[id] staff/academy/practice/[run] staff/bookings/[number]/sign-now staff/field/help/[number]/sign
    staff/field/jobs/[id]/sign-now staff/field/sign staff/field/sign/[id] staff/interview/[id] staff/no-access staff/sign/[id] staff/townhall/live`,
  renter: `
    account account/bookings account/bookings/[number] account/bookings/[number]/accident-card account/bookings/[number]/addons/pay
    account/bookings/[number]/cancel account/bookings/[number]/change account/bookings/[number]/check-in account/bookings/[number]/checkout
    account/bookings/[number]/condition-report account/bookings/[number]/extend account/bookings/[number]/offer account/bookings/[number]/pay
    account/bookings/[number]/pickup account/bookings/[number]/returned account/bookings/[number]/review account/bookings/[number]/rideshare
    account/bookings/[number]/tip account/bookings/[number]/verify account/bookings/[number]/walkthrough account/documents account/gift-cards
    account/guide account/incident account/messages account/notifications account/profile account/rewards account/trackers`,
  owner: `
    owner owner/send-to-sign owner/send-to-sign/[id] owner/account owner/banking owner/bookings owner/documents owner/earnings owner/guide owner/invoices owner/invoices/[number] owner/messages
    owner/money owner/not-an-owner owner/notifications owner/partner owner/partner/add owner/payouts owner/profile owner/review owner/rewards
    owner/statements owner/statements/[id] owner/vehicles owner/vehicles/[id] owner/vehicles/add`,
  investor: `
    investor investor/deck investor/documents investor/guide investor/model investor/profile investor/statements investor/statements/[id] investor/updates`,
  plain: `
    investor/no-access`
};

/** The kinds of the app's own screens (files under app/). */
const SCREEN_PLANS = {
  /** a page of a portal: its kind above */ portal: { main: ['call'], more: STAFF },
  home: { main: ['search', 'call', 'account', 'message'], more: ['saved', 'chat'] },
  site: { main: ['call', 'chat'], more: ['search', 'share'] },
  cars: { main: ['search', 'filter', 'call'], more: ['sort', 'dates', 'saved', 'chat', 'account'] },
  car: { room: 3, main: ['call', 'share', 'save'], more: ['chat', 'saved', 'search'] },
  saved: { main: ['call', 'search'], more: ['chat'] },
  trips: { lead: ['message'], main: ['call', 'add'], more: ['documents', 'incident', 'search'] },
  trip: { main: ['call', 'message'], more: ['directions', 'documents', 'incident', 'search'] },
  /** a step of a booking (pay, sign, verify): help one tap away */ step: { main: ['call', 'message'] },
  renter: { main: ['call', 'message'], more: ['search'] },
  rewards: { lead: ['message'], main: ['call', 'share'], more: ['search'] },
  chat: { main: ['call'] },
  ownerHome: { lead: ['message'], main: ['call', 'add'], more: ['documents', 'guide', 'search'] },
  ownerCar: { main: ['call', 'message', 'share'], more: ['documents', 'guide'] },
  owner: { main: ['call', 'message'], more: ['documents', 'guide'] },
  investor: { main: ['call'], more: ['guide', 'account'] },
  salesLeads: { lead: ['alerts'], main: ['call', 'filter'], more: ['search', 'guide'] },
  fieldToday: { lead: ['alerts'], main: ['call'], more: ['guide'] },
  person: { main: ['callthem', 'message', 'directions'], more: ['page', 'alerts'] },
  staff: { main: ['call'], more: ['alerts'] },
  more: { lead: ['alerts', 'message'], main: ['call', 'account'], more: ['chat'] },
  account: { lead: ['message'], main: ['call'], more: US },
  link: { main: ['call'] },
  plain: { main: [] }
} satisfies Record<string, BarPlan>;
export type ScreenKind = keyof typeof SCREEN_PLANS;
export const APP_SCREENS: Record<ScreenKind, string> = {
  portal: `
    (tabs)/bookings (tabs)/fleet (tabs)/inbox (tabs)/todo (tabs)/w1 (tabs)/w2 (tabs)/w3 (tabs)/w4 s`,
  home: `
    (tabs)/index`,
  site: `
    deal/[slug] info/[page] investors list-your-car/[slug] p/[...path]`,
  cars: `
    (tabs)/cars`,
  car: `
    car/[slug]`,
  saved: `
    saved`,
  trips: `
    (tabs)/trips`,
  trip: `
    trip/[number]/index`,
  step: `
    book/[slug] book/index book/sent/[number] my-request trip/[number]/accident-card trip/[number]/addons-pay trip/[number]/cancel trip/[number]/change
    trip/[number]/check-in trip/[number]/checkin trip/[number]/checkout trip/[number]/condition-report trip/[number]/extend trip/[number]/offer
    trip/[number]/pay trip/[number]/review trip/[number]/rideshare trip/[number]/sign trip/[number]/tip trip/[number]/verify trip/[number]/walkthrough`,
  renter: `
    account/documents account/gift-cards account/guide account/incident account/notifications account/profile account/rewards trackers`,
  rewards: `
    (tabs)/rewards`,
  chat: `
    chat trip/[number]/chat`,
  ownerHome: `
    (tabs)/money (tabs)/ocars (tabs)/owner owner/vehicles/index`,
  ownerCar: `
    owner/vehicles/[id]`,
  owner: `
    owner/account owner/banking owner/bookings owner/documents/form-c/[vehicle] owner/documents/form-d owner/documents/forms/[id]/official
    owner/documents/index owner/documents/screen/[code] owner/guide owner/invoices/[number] owner/invoices/index owner/money owner/not-an-owner
    owner/notifications owner/partner-agreement owner/partner/add owner/partner/index owner/payouts owner/profile owner/referral-agreement/[id]
    owner/review owner/rewards owner/sign/forms/[vehicle] owner/sign/index owner/sign/schedule/[id] owner/statements/[id] owner/statements/index
    owner/vehicles/add`,
  investor: `
    (tabs)/idocs (tabs)/imodel (tabs)/investor (tabs)/iupdates investor/deck investor/documents investor/guide investor/model investor/profile
    investor/sign/[id] investor/sign/index investor/statements/[id] investor/statements/index investor/updates`,
  salesLeads: `
    (tabs)/leads`,
  fieldToday: `
    (tabs)/field`,
  person: `
    field/job/[id] sales/lead/[id]`,
  staff: `
    field/shifts sales/offer`,
  more: `
    (tabs)/more`,
  account: `
    (tabs)/profile`,
  link: `
    careers/book/[token]/confirm careers/book/[token]/index careers/call/[token] careers/interview/[token] careers/sales-yes/[token]
    link/gift-card/[token] link/invoice/[token] link/meet/[token] link/partner/[id]/[key] link/pay/[token] link/returned/[token] link/review/[token] link/sign/document/[token]
    link/sign/agreement/[token] link/sign/driver/[token] link/sign/owner/[token] link/unsubscribe/[token] list-your-car/apply partner-invite/[token]`,
  plain: `
    +not-found kiosk auth/alert-call auth/callback auth/choose-portal auth/create-account auth/link-expired auth/reset-password auth/two-step-setup
    auth/update-password auth/verify investor/no-access settings/alerts settings/delete-account settings/location settings/notifications settings/passkeys
    settings/widget sign-in two-step web`
};

const index = (m: Record<string, string>) => new Map(Object.entries(m).flatMap(([k, v]) => v.split(/\s+/).filter(Boolean).map((p) => [p, k] as const)));
const PORTAL = index(PORTAL_PAGES); const SCREENS = index(APP_SCREENS);
const PATTERNS = [...PORTAL].filter(([p]) => p.includes('[')).map(([p, k]) => [new RegExp(`^${p.replace(/\[[^\]]+\]/g, '[^/]+')}$`), k, p] as const)
  .sort((a, b) => a[2].split('[').length - b[2].split('[').length);

/** The plan of a portal page by its path ("/admin/bookings/CC-1?tab=money"), or null when it is not on the list. */
export function portalPlan(path: string): BarPlan | null {
  const p = path.split(/[?#]/)[0]!.replace(/^\/+|\/+$/g, '');
  const k = PORTAL.get(p) ?? PATTERNS.find(([re]) => re.test(p))?.[1];
  if (!k) return null;
  const plan: BarPlan = PORTAL_PLANS[k as PortalKind];
  return /^(admin|staff)(\/|$)/.test(p) && plan.main.length ? { lead: ['alerts'], ...plan } : plan;
}
export const screenPlan = (name: string): BarPlan | null => { const k = SCREENS.get(name); return k ? SCREEN_PLANS[k as ScreenKind] : null; };
/** A page's name as a phone's bar holds it beside its buttons: "Check-ins and check-outs" was cut off mid word there. */
export const barTitle = (t: string): string => (t.length > 15 ? t.split(/ and |, |: /)[0]! : t);
export const isPortalScreen = (name: string): boolean => SCREENS.get(name) === 'portal';

/** The buttons a bar shows: what the plan asks for and this page and person have. */
export function layBar(plan: BarPlan, has: (k: BarKey) => boolean, tab: boolean): { lead: BarKey[]; main: BarKey[]; more: BarKey[] } {
  const lead = tab ? (plan.lead ?? []).filter(has).slice(0, 1) : [];
  const seen = new Set<BarKey>(lead);
  const once = (ks: BarKey[]) => ks.filter((k) => has(k) && !seen.has(k) && (seen.add(k), true));
  const want = once(plan.main);
  const room = plan.room ?? IN_SIGHT[tab ? 'tab' : 'page'];
  const must = want.filter((k) => ALWAYS_SEEN.includes(k)).slice(0, room);
  let free = room - must.length;
  const main = want.filter((k) => must.includes(k) || (!ALWAYS_SEEN.includes(k) && free-- > 0));
  const more = [...want.filter((k) => !main.includes(k)), ...once([...(tab ? [] : plan.lead ?? []), ...(plan.more ?? [])])];
  return { lead, main, more };
}
