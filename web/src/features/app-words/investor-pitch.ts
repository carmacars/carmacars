// The investor pitch deck, 2026 (release 35; docs/changes/2026-11-08-r35-investor-deck.md): the owner's slides, word for
// word, and the terms every investor-facing page states (the portal home, Live sheets and its downloads, the deck page).
// One source: change a term here and every page follows. Investor material never states the fleet's size, its
// utilization, the insurance premium or internal costs, and names only 18122211 Canada Inc. as the legal entity
// (pitch.test.ts checks both). Pure: the pages, the sheets and the unit tests share it.

export const LEGAL_ENTITY = '18122211 Canada Inc.';

/** The raise and its two options. Option 1 is the Investment Agreement (docs/source/v2_investment.md: a fixed yearly
 *  percentage, $20,000 minimum, nothing earned for the first 6 months). Option 2 stays "not open yet" until a lawyer has
 *  written its agreement: the one we have gives no share of profit (REQ-478, Dec 24). */
export const RAISE = {
  amount: 500_000,
  funds: [
    { label: 'Fleet expansion', amount: 400_000 },
    { label: 'Reserve for the funded cars', amount: 50_000 },
    { label: 'Operating cushion', amount: 50_000 }
  ],
  option1: { lowPct: 10, highPct: 15, minimum: 20_000, lockupMonths: 6 },
  option2: { lowPct: 20, highPct: 25 }
} as const;

const dollars = (n: number) => `$${Math.round(n).toLocaleString('en-CA')}`;
/** Simple interest, paid monthly: the amount x the yearly percentage / 12. */
export const monthlyInterest = (amount: number, pct: number) => (amount * pct) / 100 / 12;

/** What both options say on every page, once. */
export const OPTION_ONE_START = `Nothing is earned in the first ${RAISE.option1.lockupMonths} months.`;
export const OPTION_TWO_STATE = 'Not open yet: it needs its own agreement first.';

/** The terms in plain words, the same on every page (label, text). */
export const TERMS: ReadonlyArray<readonly [string, string]> = [
  ['The raise', `${dollars(RAISE.amount)}: ${RAISE.funds.map((f) => `${dollars(f.amount)} ${f.label.toLowerCase()}`).join(', ')}.`],
  ['Option 1: interest', `${RAISE.option1.lowPct} to ${RAISE.option1.highPct}% a year, fixed. Minimum ${dollars(RAISE.option1.minimum)}. ${OPTION_ONE_START} Then paid monthly, simple interest (${dollars(monthlyInterest(RAISE.amount, RAISE.option1.lowPct))} to ${dollars(monthlyInterest(RAISE.amount, RAISE.option1.highPct))} a month on ${dollars(RAISE.amount)}).`],
  ['Option 2: profit share', `${RAISE.option2.lowPct} to ${RAISE.option2.highPct}% profit share from the cars this money puts on the road. ${OPTION_TWO_STATE}`],
  ['Who may invest', 'Offered only to eligible investors under a prospectus exemption.'],
  ['Your agreement', 'Final terms are set in the signed agreement.'],
  ['Who you invest with', LEGAL_ENTITY]
];

/** The examples of Option 1 (simple interest, paid monthly) at the low and high end. */
export const EXAMPLE_AMOUNTS = [50_000, 100_000, 250_000, 500_000] as const;
export function optionOneRow(amount: number) {
  const lo = monthlyInterest(amount, RAISE.option1.lowPct), hi = monthlyInterest(amount, RAISE.option1.highPct);
  return { amount, monthlyLow: lo, monthlyHigh: hi, yearlyLow: lo * 12, yearlyHigh: hi * 12 };
}

/** The per-car figures of the deck (October actual; 25 days is an illustration). */
export const PER_CAR = { perRentedDay: 112, exampleDays: 25, multiplier: 3.2 } as const;
export const perCarRevenue = (days: number = PER_CAR.exampleDays) => PER_CAR.perRentedDay * days;

// offer ends without a period: every caller adds it ("Inc." last gave "Inc..")
export const FOOTNOTES = {
  illustration: `${PER_CAR.exampleDays} rented days is an illustration, not a forecast.`,
  internal: 'The figures are internal and unaudited.',
  offer: `Offered only to eligible investors under a prospectus exemption. The signed agreement with ${LEGAL_ENTITY} sets the final terms`
} as const;

export interface PitchSlide { id: string; title: string; kicker: string; tone?: 'dark' | 'red' | 'grey' }

/** The slides, in order (PitchDeck lays each out). */
export const SLIDES: PitchSlide[] = [
  { id: 'cover', title: 'Investor presentation 2026', kicker: 'CarmaCars', tone: 'dark' },
  { id: 'model', title: 'Three ways to put cars on the road', kicker: 'The model' },
  { id: 'lines', title: 'Five business lines', kicker: 'Business lines', tone: 'grey' },
  { id: 'competitors', title: 'Big chains, peer-to-peer, and CarmaCars', kicker: 'Competitors', tone: 'grey' },
  { id: 'difference', title: 'What makes us different', kicker: 'The difference' },
  { id: 'platform', title: 'Found in search, answered by AI', kicker: 'Search and AI' },
  { id: 'platform-today', title: 'What runs today, and what is being built', kicker: 'The platform', tone: 'grey' },
  { id: 'demand', title: 'The demand is already here', kicker: 'Demand, November 2026', tone: 'dark' },
  { id: 'per-car', title: 'What one car earns', kicker: 'Per car' },
  { id: 'ask', title: `The ask: ${dollars(RAISE.amount)}`, kicker: 'The ask', tone: 'red' },
  { id: 'about', title: 'About us', kicker: 'About' }
];

export const COVER = { kicker: 'Investor presentation 2026', title: 'Car rental, rebuilt for Ontario.', line: 'What goes around, drives around.' } as const;

export const MODEL = {
  supply: ['Owner program', 'Leased fleets', 'Partner fleets'],
  lead: 'Every rental earns more than the daily rate.',
  extras: ['Delivery', 'Young driver fees', 'Protection plans', 'Add-ons', 'Insurer-billed replacement rentals', 'After-trip charges']
} as const;

/** Big chains and peer-to-peer by what they are; what CarmaCars offers, point by point. */
export const COMPETITORS = {
  others: [{ title: 'Big chains', text: 'Rental counters and desks' }, { title: 'Peer-to-peer', text: 'Cars listed by individual hosts' }],
  carmacars: ['18+ on most cars', 'Delivered anywhere in Ontario', 'Your own policy, your card\u2019s coverage, or ours', 'Real staff, 24/7', 'Weekly and monthly plans', 'Billed straight to the insurer']
} as const;

/** The five business lines (the owner, release 35): every line is CarmaCars' own revenue. */
export const BUSINESS_LINES = [
  { title: 'Our own cars', text: 'Rented directly; we keep the full rental income.' },
  { title: 'Owners\u2019 cars, fully managed', text: 'Covered under our fleet policy; we run every rental for a management fee.' },
  { title: 'Coverage for self-managing owners', text: 'Owners who run their own cars get coverage under our fleet policy for a monthly fee.' },
  { title: 'Turo management', text: 'We run an owner\u2019s Turo listing and trips for a management fee.' },
  { title: 'Brokering partner fleets', text: 'Other rental companies\u2019 cars rented through us for a commission.' }
] as const;

/** Search and AI (releases 35 and 36): the footprint and what AI does in the daily work. The live Search Console
 *  figures (clicks, impressions, the weekly trend) follow the deck (SearchTraction). */
export const PLATFORM = {
  search: [
    { big: '18', text: 'languages spoken across the GTA, every search page in each' },
    { big: '7', text: 'page families: places, needs, cars and models, events, airports, comparisons, renting vs owning' }
  ],
  /** REQ-103: programmatic SEO as a feature, with no page count (the owner: no page-count promises). */
  programmatic: 'Programmatic SEO: search pages for cars, places and what people look for (rideshare and delivery work, occasions, detailing, body shop), built from our data and kept current by the platform.',
  ai: [
    'Automatic answers to common questions by text, email and chat, around the clock',
    'Every call from the site recorded, transcribed and summarised on the customer\u2019s history',
    'An intent score on every lead (hot, warm or cold) with what they want, so sales call the right person first'
  ]
} as const;

/** REQ-1365: what is live and what is not yet. A line moves from `next` to `live` only when it is switched on for real people. */
export const PLATFORM_TODAY = {
  live: [
    'Booking online from search to signature, with card payments, deposit holds and Rewards',
    'Portals for renters, owners, partner companies, staff and investors',
    'Owner statements and payouts that check themselves before they go',
    'Insurance replacement rentals, from the claim to the paid invoice',
    'Software agents that answer waiting messages and hand hard cases to a person',
    'Hiring, training and staff pay on the same platform'
  ],
  next: [
    'The phone app in the stores: the iPhone version is in testing and in Apple\u2019s review',
    'A GPS tracker in every car, shown on our live map',
    'Apple Wallet passes for bookings, Rewards and owners\u2019 earnings',
    'Expense cards for field staff',
    'Automatic answers on WhatsApp, Instagram and Messenger'
  ]
} as const;

export const DIFFERENCE = ['Capital-light supply', 'One fleet insurance policy', 'Our own platform, with no per-booking fee', 'Search and AI visibility'] as const;

export const DEMAND = [
  { big: '8 to 11', text: 'rental requests a day from organic traffic alone' },
  { big: 'About 15%', text: 'of requests filled' },
  { big: '$0', text: 'spent on marketing' },
  { big: '$45k+', text: 'collected since opening mid-October' },
  { big: '25', text: 'commission-only sales staff being onboarded' }
] as const;

// REQ-181 (Nov 29): no owner's name anywhere outside Admin, so the slide gives the roles only.
export const ABOUT = {
  people: [{ name: 'Co-founder', role: 'Director' }, { name: 'Co-founder', role: 'Director' }],
  text: 'Two co-founders and directors run the business side by side.'
} as const;

export { dollars };
