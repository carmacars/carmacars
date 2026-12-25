// The words of the search pages' shared blocks (the search page kit, the cars ready to book, the short answer, the request
// box, the closing band): one copy for the website's pages and the app's native pages (REQ-844, the mobile API's content.path
// route). No imports.
export type TrustLine = readonly [icon: 'shield' | 'clock' | 'truck' | 'star' | 'users' | 'car', text: string];

export const SEO_WORDS = {
  /** the trust band of a rental page, and of a service page (detailing, body shop, buying help) */
  trustRent: [['shield', 'No payment to request'], ['clock', 'A person confirms the car and the price'], ['truck', 'Delivered or picked up'], ['star', 'Every fee shown before you pay']] as readonly TrustLine[],
  trustService: [['users', 'A person reads every request'], ['clock', 'We reply by email or phone'], ['car', 'A rental car while yours is in'], ['shield', 'Nothing is charged to ask']] as readonly TrustLine[],
  carsReady: 'Cars ready to book',
  readyLead: 'Ready to book now, delivered or picked up in Toronto:',
  requestH: 'Request this exact car',
  requestP: (want: string) => `Tell us your dates and we look for ${want} for you. Nothing is booked or charged.`,
  requestBtn: 'Request it',
  seeEvery: 'See every car',
  ctaH: 'Pick a car, send a request.',
  ctaP: 'No payment until we confirm the car and the price.',
  ctaBtn: 'Find a car',
  /** the phone's sticky action (kit/Kit.tsx KitSticky) when a page names none */
  sticky: { title: 'Pick a car, send a request', sub: 'No payment until we confirm', cta: 'See the cars' },
  answerH: 'The short answer', answerMore: 'Prices, hours, payment and how to book',
  questions: 'Questions',
  related: 'Related pages',
  reviewsH: 'What renters say',
  reviewsLead: (count: number, average: number | null) => `${count} ${count === 1 ? 'review' : 'reviews'} from CarmaCars renters${average !== null ? `, ${average} out of 5 on average` : ''}, each with where we received it.`,
  servicesKicker: 'Services',
  servicesH: 'More from CarmaCars',
  servicesP: 'Renting a car is one of the things we do.',
  servicesLink: 'See every service',
  carsLive: (hst: string) => `Live prices before ${hst} HST. Each car has its own page, photos and calendar.`,
  sectionsKicker: 'Good to know',
  detailKicker: 'The detail',
  detailH: 'Cars, prices, rules and local facts',
  glance: 'At a glance',
  readMore: 'Read more',
  fullTable: 'See the full table',
  sources: 'Sources',
  allLinks: (n: number) => `All ${n}`,
  priceKicker: 'Price',
  priceH: 'What it costs',
  priceP: (hst: string) => `Live prices from the cars on this page, before ${hst} HST. Your offer shows the full total before you pay.`
} as const;

/** The car rental hub (/car-rental). */
export const CAR_RENTAL_HUB = {
  h1: 'Car rental in Toronto and the GTA',
  lead: 'We deliver to any address in the city and the suburbs, and to {{airports}}. Pick your area or the way you want to rent.',
  placesH: 'Where we deliver',
  usesH: 'Ways to rent',
  moreH: 'More places',
  moreP: 'We deliver within the Toronto area and to its airports. For anywhere else, each place page says how far it is from us and takes a request.',
  services: [['Car detailing', '/detailing'], ['Auto body shop', '/body-shop'], ['Place data sources', '/place-data']] as ReadonlyArray<readonly [string, string]>,
  ctaH: 'Not sure where to start?',
  ctaP: 'Every car shows its own dates, prices and delivery fee.'
} as const;

/** Every make and model (/makes). */
export const MAKES = {
  h1: 'Every make and model',
  lead: 'Each model has a page for every year and Canadian trim, with the figures from public sources and the cars we rent.',
  empty: 'The catalog is not loaded yet.'
} as const;

/** The place directory (/places, /places/<n>). */
export const PLACES = {
  h1: 'Every place we cover',
  lead: (brand: string) => `Every place with a ${brand} page, a thousand to a page. A place page never means we have a location there: we have one, in Toronto, and deliver around it.`,
  empty: 'No places are loaded yet.',
  pageH1: (n: number) => `Places, page ${n}`,
  pageLead: 'Each place has its own car rental page, with links to its detailing, body shop and buying help pages.',
  kind: { country: 'Countries', province: 'Provinces and states', region: 'Regions and counties', area: 'Areas', city: 'Cities and towns', neighbourhood: 'Neighbourhoods', airport: 'Airports' } as Record<string, string>,
  every: 'Every page'
} as const;

/** Compare cars (/compare). */
export const COMPARE = {
  h1: 'Compare cars',
  lead: 'Price, deposit, seats and gearbox, side by side.',
  empty: 'Tap Compare on up to 4 cars to see them side by side.',
  fleet: 'See the fleet',
  takeOut: 'Take out',
  clear: 'Clear compare'
} as const;
