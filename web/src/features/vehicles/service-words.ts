// The words of the vehicle pages' service and buying blocks (twin.tsx, year-place.tsx): a rental while the car is in, rent it
// before you buy, the cars for sale, what to check, the request. One copy for the website and the app (REQ-844). No imports.
import { withArticle } from '../../lib/article.ts';
type Mode = 'rental' | 'sale' | 'detailing' | 'bodyshop';
export const SERVICE_WORDS = {
  shop: { title: 'A rental while yours is in the shop', text: 'A trusted shop does the work and you keep driving while it has your car. We deliver a rental to you, by the day, at our usual rates.',
    request: (name: string) => `a rental while my ${name} is in the shop` },
  repair: { title: 'An insurance replacement rental while it is repaired', text: 'Your car is in the shop; you keep driving. We deliver a rental to you, by the day, and bill your insurer when the claim covers it.',
    request: (name: string) => `insurance replacement rental while my ${name} is repaired` },
  detail: { title: 'Rent a car while yours is detailed', text: 'Keep driving while your car is in: we deliver a rental to you and collect it when yours is ready.',
    request: (name: string) => `a rental while my ${name} is detailed` },
  buyFirst: { title: 'Rent it for a week before you buy', text: (name: string) => `A week of your own driving tells you more than a test drive: the commute, the parking, the fuel. Rent ${withArticle(name)} from us first.`,
    request: (name: string) => `${name} for a week, before buying` },
  seeCars: 'See cars to rent',
  rentThe: (name: string) => `Rent the ${name}`,
  requestRental: 'Request a rental',
  forSaleH: (n: number) => (n ? 'For sale by us now' : 'For sale'),
  forSaleNone: (name: string) => `Rent ${withArticle(name)} for a week to try it on your own roads, and tell us what you want: we look for one for you.`,
  seeAndRent: 'See the car and rent it first',
  findH: (mode: Mode, finance: boolean, term: string | null, name: string) => (mode === 'sale' ? (finance ? `Ask us about the ${name}` : 'Find me this car') : `Request ${(term ?? '').toLowerCase()}`),
  findP: (mode: Mode, auto: boolean, name: string) => (mode === 'sale' ? `Tell us your budget and when you want to buy; we look for ${withArticle(name)} for you and reply within one business day.`
    : auto ? 'Tell us when suits you. A person replies within one business day and arranges it with a trusted shop or recommends one; the shop sets its own price and time.'
      : 'Tell us when suits you; we reply within one business day with a time and a price.'),
  checkH: (name: string) => `What to check when buying the ${name}`,
  recalls: (n: number) => (n ? `NHTSA lists ${n} recall campaign${n === 1 ? '' : 's'} for this model year. Ask the seller for proof each one was fixed; a dealer can check it by the VIN.` : 'NHTSA lists no recall campaign for this model year.'),
  complaints: (total: number, top: string) => `Owners filed ${total.toLocaleString('en-CA')} complaint${total === 1 ? '' : 's'} with NHTSA${top ? `, most often about ${top}` : ''}. Have those parts checked before you buy.`,
  noComplaints: 'No owner complaints are on file with NHTSA for this model year.',
  recallSource: 'Source: NHTSA (US) recall campaigns and owner complaints for this model year.'
} as const;
