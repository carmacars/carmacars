// The words of this area's pages, read by the website's page and the app's screen alike (REQ-844 APP+WEB rule: one
// copy, so a change shows in both). No imports.

// ---------------------------------------------------------------- the owner portal's menu (features/owner/menu.ts)
export interface MenuEntry { href: string; label: string; icon: string; exact?: boolean; also?: string[]; count?: 'unread' | 'messages'; partner?: true }
// REQ-984 (Mahad doc 2 edit 36): "Owners and partners short menu (Cars, Bookings, Earnings, Statements, Messages)".
// Earnings is the home (what you earned this month and the next payout); Statements is the money page (statements,
// payouts, invoices); Documents, Rewards and Account moved into the account menu at the top (OWNER_MORE_LINKS).
export const OWNER_MENU_LINKS: MenuEntry[] = [
  { href: '/owner/vehicles', label: 'Cars', icon: 'car' },
  { href: '/owner/vehicles?tab=bookings', label: 'Bookings', icon: 'doc', also: ['/owner/bookings'] },
  { href: '/owner', label: 'Earnings', icon: 'chart', exact: true, also: ['/owner/earnings'] },
  { href: '/owner/money', label: 'Statements', icon: 'card', also: ['/owner/statements', '/owner/payouts', '/owner/invoices'] },
  { href: '/owner/messages', label: 'Messages', icon: 'chat', count: 'messages' }
];
export const OWNER_MORE_LINKS: MenuEntry[] = [
  // REQ-989 (6433): a partner rental company's desk: cars and prices, availability, rules and insurance, agreements (partners only)
  { href: '/owner/partner', label: 'Partner desk', icon: 'chart', partner: true, also: ['/owner/partner/add'] },
  { href: '/owner/documents', label: 'Documents', icon: 'doc', also: ['/owner/sign', '/owner/review', '/owner/partner-agreement'] },
  // r48 (3262): the owner's rewards (not for a partner rental company: OwnerNav leaves it out)
  { href: '/owner/rewards', label: 'Rewards', icon: 'star' },
  { href: '/owner/account', label: 'Account', icon: 'user', count: 'unread', also: ['/owner/profile', '/owner/banking', '/owner/notifications'] }
];
export const CARS_TAB_LABELS = { cars: 'Your cars', bookings: 'Bookings', referred: 'Cars you referred' } as const;
export const MONEY_TAB_LABELS = { statements: 'Statements', payouts: 'Payouts', invoices: 'Invoices' } as const;
export const ACCOUNT_TAB_LABELS = { profile: 'Profile', banking: 'Banking', notifications: 'Notifications' } as const;
/** The app's menu on the owner tab: each menu link of the site and the pages under it (the site's tabs and sub-pages). */
export const OWNER_APP_MENU: Array<{ label: string; href: string; items: Array<{ label: string; href: string }> }> = [
  { label: 'Messages', href: '/owner/messages', items: [] },
  { label: 'Cars', href: '/owner/vehicles', items: [{ label: CARS_TAB_LABELS.cars, href: '/owner/vehicles' }, { label: CARS_TAB_LABELS.bookings, href: '/owner/bookings' }, { label: 'Add cars', href: '/owner/vehicles/add' }] },
  { label: 'Money', href: '/owner/money', items: [{ label: MONEY_TAB_LABELS.statements, href: '/owner/statements' }, { label: MONEY_TAB_LABELS.payouts, href: '/owner/payouts' }, { label: MONEY_TAB_LABELS.invoices, href: '/owner/invoices' }] },
  { label: 'Documents', href: '/owner/documents', items: [{ label: 'Sign', href: '/owner/sign' }, { label: 'Review your details', href: '/owner/review' }, { label: 'Partner agreement', href: '/owner/partner-agreement' }] },
  { label: 'Partner desk', href: '/owner/partner', items: [{ label: 'Cars and prices', href: '/owner/partner' }, { label: 'Add cars', href: '/owner/partner/add' }] },
  { label: 'Rewards', href: '/owner/rewards', items: [] },
  { label: 'Account', href: '/owner/account', items: [{ label: ACCOUNT_TAB_LABELS.profile, href: '/owner/profile' }, { label: ACCOUNT_TAB_LABELS.banking, href: '/owner/banking' }, { label: ACCOUNT_TAB_LABELS.notifications, href: '/owner/notifications' }] },
  { label: 'Guide', href: '/owner/guide', items: [] }
];

// ---------------------------------------------------------------- home (/owner)
export const HOME = {
  kicker: 'Owner portal', partnerKicker: (n: string) => `Partner portal · ${n}`, hello: (name: string) => `Hello, ${name}`,
  signed: ['Signed', 'Thank you: your signature is recorded and CarmaCars countersigned. Your signed copies appear in Documents within a few minutes, and we email them to you.'],
  account: ['Your owner account is open', 'Add your first car whenever you are ready.'],
  applied: ['Application received', 'We reply within 1 business day with the terms for each vehicle.'],
  nextKicker: 'Next step', review: 'Review or correct your details',
  partnerNoCars: ['No cars yet', 'CarmaCars adds your cars once we agree which ones join. Questions? Reply to any of our emails.'], partnerSign: 'Read and sign your partner agreement',
  firstCar: ['Add your first car', 'Start with the VIN: we look the car up and fill in the details. Then choose how it will work and we reply within 1 business day with its terms.'],
  alsoNeeds: 'Also needs you', needsAttention: 'Needs your attention',
  earnedFinal: 'Earned this month', earnedSoFar: 'Earned so far this month', onStatement: 'On your statement', approved: 'Statement approved', provisional: 'Provisional until the statement',
  carsOut: 'Cars out now', nextPayout: 'Next payout', payoutOn: (d: string) => `On ${d}`, payoutOnStatement: 'Amount on your statement',
  leasePayment: 'Next lease payment', afterCheck: 'After our check', noFees: 'No fees: no invoices or debits', commission: 'CarmaCars commission',
  feesDue: 'Fees due now', nextDebit: (m: string, d: string) => `Next debit ${m} on ${d}`, nextBilling: (d: string) => `Next billing ${d}`,
  carsNow: 'Your cars right now', more: (n: number) => `+${n} more`, plateToCome: 'Plate to come',
  plateTile: (n: number) => (n === 1 ? 'Add the plate of 1 booked car' : `Add the plates of ${n} booked cars`), plateTileNote: 'A car with a booking needs its plate on file before it is handed over. As on the ownership permit.', plateTileCta: 'Add the plate',
  comingUp: 'Coming up', allBookings: 'All bookings', noneComing: 'No bookings coming up yet.', unavailable: 'Unavailable', onRentNow: 'On rent now', confirmed: 'Confirmed',
  invoicesPaid: 'Invoices being paid', allInvoices: 'All invoices', yourCars: (n: number) => `Your cars (${n})`, addVehicle: 'Add a vehicle', allCars: (n: number) => `All ${n} cars`
};
export const ATTENTION = {
  processing: { title: 'Your payment is processing', note: 'A pre-authorized debit takes 3 to 5 business days to clear. We email you when it does.', href: '/owner/money?tab=invoices', cta: 'See invoices' },
  payout: { title: 'Add the bank account we pay you into', note: 'Payouts need it.', href: '/owner/account?tab=banking', cta: 'Banking' }
};
export interface NextStep { title: string; note: string; href: string; cta: string }
/** The home's one next thing to do (04-owner.md section 2): an updated schedule, the partner agreement, the agreements, a
 *  government form, then invoices to pay. `day` and `cents` are the page's own formats. */
export function ownerNextStep(x: {
  changes: Array<{ change_id: string; vehicle_name: string; effective_from: string }>; partner: { agreement_status: string } | null; previewOnly: boolean; signingNeeded: boolean;
  onScreen: Array<{ label: string }>; checklist: { done: number; total: number } | null;
  formsCar: { vehicle_id: string; name: string; forms: { to_sign?: number; changed?: number; needed: number } } | null;
  due: Array<{ invoice_number: string; vehicle_name: string; balance_cents: number }>;
}, day: (iso: string) => string, cents: (c: number) => string): NextStep | null {
  const { changes, partner, due, formsCar } = x;
  if (changes.length) return { title: `Sign the updated Vehicle Schedule for the ${changes[0]!.vehicle_name}`, note: `The terms we agreed apply from ${day(changes[0]!.effective_from)} once you sign. Your current terms stay until then.`, href: `/owner/sign/schedule/${changes[0]!.change_id}`, cta: 'Read and sign' };
  if (partner && partner.agreement_status !== 'signed') return { title: 'Sign your partner agreement', note: 'Your partner agreement with CarmaCars is ready: your cars, our commission and how we pay you. It is filled in for you; check it and sign on this screen.', href: '/owner/sign', cta: 'Check and sign' };
  if (x.previewOnly) return { title: 'Your agreements are filled in: terms pending approval', note: 'Read them now, filled in from your application. You can sign once CarmaCars approves your terms; we email you when they are ready.', href: '/owner/sign', cta: 'Read your agreements' };
  if (x.signingNeeded || x.onScreen.length) return { title: `Sign your documents (${x.checklist ? `${x.checklist.done} of ${x.checklist.total} signed` : 'ready'})`, note: `${x.onScreen.map((i) => i.label).filter((v, n, a) => a.indexOf(v) === n).join(', ') || 'Your agreements'}: filled in from what you gave us. Check the key values and sign once for all of them, in about a minute.`, href: '/owner/sign', cta: 'Check and sign' };
  if (formsCar) {
    const again = (formsCar.forms.changed ?? 0) > 0;
    return { title: again ? `Sign the government forms for the ${formsCar.name} again` : `Sign your government forms for the ${formsCar.name}`,
      note: again ? 'A value on a form changed after you signed it. Check it and sign it again; it takes a minute.'
        : `${formsCar.forms.to_sign} of ${formsCar.forms.needed} form${formsCar.forms.needed === 1 ? '' : 's'} to sign on screen. Each is the official form, filled in from your application and your car; check it, then sign it.`,
      href: `/owner/sign/forms/${formsCar.vehicle_id}`, cta: 'Check and sign' };
  }
  if (due.length) return { title: due.length === 1 ? `Pay invoice ${due[0]!.invoice_number}` : `Pay ${due.length} invoices`, note: `${cents(due.reduce((s, i) => s + i.balance_cents, 0))} due: ${due.map((i) => i.vehicle_name).join(', ')}. Pay by card or e-Transfer.`, href: due.length === 1 ? `/owner/invoices/${due[0]!.invoice_number}` : '/owner/money?tab=invoices', cta: due.length === 1 ? 'Pay now' : 'See invoices' };
  return null;
}

// ---------------------------------------------------------------- Cars (/owner/vehicles)
export const CARS = {
  title: 'Cars',
  purposeCars: 'Where each car is right now, this month so far, its terms and what it still needs. Open one for its months and bookings.',
  purposeBookings: 'What is out now, what is booked ahead and what is finished, with the money of each booking. Filter by car.',
  purposeReferred: 'The cars of the owners you referred: bookings, use and revenue, read only. Your referral share is on your statements.',
  addVehicle: 'Add a vehicle', addFromVins: 'Add cars from a VIN list',
  noVehicles: 'No vehicles yet', partnerNoCars: 'CarmaCars adds your cars once we agree which ones join.', addFirst: 'Add your first vehicle',
  referralSign: 'Sign your Referral Override Agreement', referralLine: (who: string) => `The cars of ${who}: read and sign`,
  limitsTitle: 'Price limits for every car', limitsBody: 'The lowest and highest daily rate your cars are rented at. Short-notice and booked-ahead pricing, promo codes and our offers stay between them. A car can have its own on its page.',
  termsTitle: 'Your terms, car by car', termsNote: (days: number) => `Lower amounts apply from the date in our notice. A higher fee comes with ${days} days' written notice; a higher Revenue Share only once you sign an updated Vehicle Schedule.`,
  everyStep: 'Every step for this vehicle', daysRented: 'Days rented', bookings: 'Bookings', rentalCharges: 'Rental charges',
  onRentUntil: 'On rent until', nextBooking: 'Next booking', noneComing: 'No booking coming up', yourNextStep: 'Your next step', nextStep: 'Next step'
};
export const REFERRED = { share: (pts: string) => `Your share: ${pts} points of its revenue`, used: 'Used in the last 30 days', bookingsMonth: 'Bookings this month', revenueMonth: 'Revenue this month', revenue3m: 'Revenue, last 3 months', sharePaid: 'Referral share paid to you', booked: 'Booked' };
export const LIMITS = {
  min: 'Minimum a day ($)', max: 'Maximum a day ($)', noMin: 'No minimum', noMax: 'No maximum',
  inherited: (from: string) => `Empty here: your limits for every car apply (${from}).`,
  note: 'The rental after lead-time pricing, promo codes and discounts, divided by the days, stays between these. Fees, add-ons and tax are not counted. Empty is no limit.',
  save: 'Save price limits', saving: 'Saving', saved: 'Saved. New quotes and offers use it.',
  typeAmount: 'Type an amount in dollars, or leave it empty for no limit.', minAboveMax: 'The minimum is above the maximum.'
};

// ---------------------------------------------------------------- Cars > Bookings
export const BOOKINGS = {
  bookOwn: 'Book my own car', next6: 'Your cars, the next six weeks', last6: 'The last six weeks', free: 'Free these weeks',
  key: [['trip', 'on a trip'], ['upcoming', 'booked'], ['past', 'finished'], ['own', 'your own use'], ['unavailable', 'unavailable']] as Array<[string, string]>,
  allCars: 'All cars',
  explain: 'On a managed rental we show dates and status only; renter details stay with CarmaCars. A booking marked Booked shows its amount once CarmaCars approves the statement that covers it. Dates marked Unavailable are not part of your revenue. Amounts are rental charges before tax: your share and every deduction are on your statement.',
  empty: { trip: ['No car is out right now', 'When a renter picks up one of your cars, the trip shows here until the car is back.'], upcoming: ['Nothing booked ahead yet', 'Confirmed bookings show here as soon as a renter books one of your cars.'], past: ['No past bookings yet', 'Finished and cancelled bookings are kept here.'] } as Record<'trip' | 'upcoming' | 'past', [string, string]>,
  totals: { bookings: 'Bookings', days: 'Rental days', shown: 'Rental charges shown', none: 'None yet', toCome: 'Amounts still to come', withStatement: (n: number) => `${n} with your statement` },
  older: (max: number, n: number) => `Showing the ${max} most recent of ${n}. Every rental is in the rental history below.`,
  money: 'Money', renter: (n: string) => `Renter: ${n}`, days: (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`,
  calendar: 'Calendar: this month and next', calNone: 'No bookings this month.', calSome: (n: number) => `${n} bookings this month.`
};
export const HISTORY = {
  title: 'Rental history', lead: 'Every rental your cars have been on. Your earnings are what your approved statements carried for each rental.',
  failed: 'Your rental history could not be loaded just now. Try again in a moment.',
  rentals: 'Rentals', days: 'Rental days', earned: 'On your statements', notOn: 'Not yet on a statement',
  car: 'Car', allCars: 'All cars', show: 'Show', oldest: 'Oldest first', newest: 'Newest first',
  showing: (a: number, b: number, n: number, newest: boolean) => `Showing ${a} to ${b} of ${n}, ${newest ? 'newest' : 'oldest'} first.`,
  noneCar: 'No rentals on this car yet.', none: 'No rentals on your cars yet.', previous: 'Previous', next: 'Next', page: (a: number, b: number) => `Page ${a} of ${b}`,
  foot: 'Times are Toronto time. A cancelled booking is listed only when a charge was kept, with your part of it. Renter details, payments and deposits stay with CarmaCars.',
  cols: { booking: 'Booking', pickup: 'Pickup', ret: 'Return', status: 'Status', earnings: 'Your earnings' }
};
export const OWN_BOOKING = {
  none: 'You can book your own car once it is enrolled.', vehicle: 'Vehicle', pickup: 'Pickup', ret: 'Return', who: 'Who\'s driving?', me: 'Me', other: 'Someone else (a family member or friend)',
  name: 'Their full name (as on their licence)', email: 'Their email', phone: 'Their phone', dob: 'Their date of birth',
  driverNote: 'They are the main driver: they get their own link to add their licence and a selfie and to sign the rental agreement. The main driver needs an Ontario licence.',
  note: 'Note (optional)', ack: (other: boolean) => `I am responsible for this booking: the deductible ($2,500) and any damage, tickets, tolls and fees during it are billed to me${other ? ', even though someone else drives' : ''}.`,
  rules: (other: boolean) => `No price and no deposit. A renter's confirmed booking comes first. 30 days at most. ${other ? 'You and the driver each sign the rental agreement before pickup.' : 'You sign the rental agreement before pickup.'}`,
  requested: 'Requested', booking: (n: string) => `Booking ${n}. Follow it in your trips.`, soon: 'We confirm it shortly.', send: 'Book my car', sending: 'Sending'
};

// ---------------------------------------------------------------- one car (/owner/vehicles/[id])
export const VEHICLE = {
  back: 'Cars', plateTitle: 'Add the plate', plateBody: 'Once your car is registered, add its plate here. We need it before the car is listed on the website or handed to a renter.',
  plate: 'Plate', plateHint: 'As on the ownership permit, for example ABCD 123.', plateAdd: 'Add the plate', plateAdding: 'Adding', plateAdded: (p: string) => `Plate ${p} added. Thank you.`,
  stepsTitle: 'Your car\'s steps', onboarding: 'Onboarding', docsTitle: 'Your documents', docsBody: 'What your car\'s route asks for. Take photos with your phone or choose a PDF; we check each one.',
  photosTitle: 'Add photos', estimate: (m: string) => `Registry and inspection estimate: about ${m}, which you pay directly to ServiceOntario and the inspection station, not to CarmaCars. Amounts may vary.`,
  uploadReceived: 'Received', uploading: 'Uploading', addPage: 'Add another page', takePhotos: 'Take photos or choose files', choosePdf: 'Choose a PDF',
  listingTitle: 'Listing photos', listingOn: 'Your car is on the website. New photos replace the current ones once our team approves them.',
  listingNew: 'Take the photos for the website: 13 set angles and the odometer. We write the details, edit the backgrounds and publish the car after a review.',
  comingUp: 'Coming up', yourBooking: 'Your booking', locationTitle: 'Where your car is', trackerTitle: 'Tracker alerts',
  bookingsTitle: 'Bookings', noBookings: 'No bookings yet.', bookSelf: 'Book it for myself', invoicesTitle: 'Invoices', noInvoices: 'No invoices yet.',
  fleetTitle: 'Fleet lease', fleetNote: 'The tier was set when you added the car and does not change. You pay CarmaCars no fees.',
  termsTitle: 'Terms', limitsTitle: 'Price limits', limitsBody: 'The lowest and highest daily rate this car is rented at. Short-notice and booked-ahead pricing, promo codes and our offers stay between them.',
  leavingTitle: 'Leaving', seeListing: 'See the listing', notListed: 'Not listed yet',
  noticeGiven: (d: string, by: string) => `Notice given. Exit Date ${d}. Transfer-back fees are paid by ${by}.`,
  buyout: (status: string, asked: string, ends: string) => `${status}. Asked ${asked}; the notice ends ${ends}.`,
  onboardingStop: 'This vehicle is still being onboarded. To stop, call or message us and we withdraw it.', noNotice: 'Notice cannot be given on this vehicle now.',
  declined: (d: string, note: string | null) => `Your buyout request of ${d} was declined${note ? `: ${note}` : ''}.`,
  serviceTitle: 'Service and maintenance', serviceBody: 'We track the oil changes, brakes, tires and inspections of your car and book them when due. You pay for maintenance (your agreement, 11.1): a service we pay for is deducted on your statement.',
  noService: 'No service recorded yet.', checkins: 'Check-in visits', handoffsTitle: 'Pickup from owner and return to owner',
  handoffsBody: 'The car\'s condition when we picked it up from you and when we gave it back: the photos, km and fuel.'
};
export const EXIT = {
  reason: 'Reason (optional)', to: 'Return the registration to', toHint: 'Leave empty for you. Or a person\'s name and address.', give: 'Give notice', sending: 'Sending',
  received: (d: string) => `Notice received. Exit Date ${d}.`, ask: 'Ask us to buy it', buyNote: 'Anything we should know (optional)', buySend: 'Send the request', cancel: 'Cancel'
};
export const APP_TASK = {
  kicker: (n: string) => `Application ${n}`, title: 'We need a little more', note: 'Note from our team:', how: 'Upload documents on your vehicle\'s page, then tell us here. You can also reply to our email with them attached.',
  answer: 'Your answer', send: 'Send my answer', sending: 'Sending', thanks: ['Thank you', 'We have your answer and review it within 1 business day.']
};

// ---------------------------------------------------------------- Add cars (/owner/vehicles/add)
export const ADD_CARS = {
  title: 'Add cars', purpose: 'Several cars at once from their VINs. For one car with its photos and details, use Add a vehicle.',
  done: 'Open each car from Cars for its photos and next steps.', one: 'Add one vehicle with all its details'
};

// ---------------------------------------------------------------- not an owner (/owner/not-an-owner)
export const NOT_OWNER = {
  title: 'No owner account here yet', text: 'This sign-in is not linked to a car owner. Apply to list your car, or sign in with the email you applied with.',
  signIn: 'Sign in to continue.', signInButton: 'Sign in', signedInAs: 'You are signed in as', apply: 'Apply to list your car', portals: 'Your portals'
};

// ---------------------------------------------------------------- the owner landing pages (/list-your-car/[slug], REQ-701)
export const OWNER_LANDING = {
  steps: [
    ['Tell us about the car', 'Year, make, model, kilometres, and whether it is owned outright, financed or leased.'],
    ['Sign the agreements', 'An enrolment agreement and a title agreement, signed online.'],
    ['One registry visit', 'We fill in the forms, book the visit and attend with you. You pay ServiceOntario directly.'],
    ['Tracker and insurance', 'We install a GPS tracker and add the car to our fleet policy.'],
    ['Photos, listing, first booking', 'We detail the car, photograph it and list it. Then it is open for requests.']] as Array<[string, string]>,
  rows: [['Payout', '{{payoutDay}} of each month'], ['Minimum term', 'None'], ['Notice to leave', '{{exitNotice}}'], ['Security deposit', 'None'], ['Your own use', 'Free when not booked']] as Array<[string, string]>,
  cta: 'Apply to list your car', stepsTitle: 'How listing works', faqTitle: 'Questions people ask', moreTitle: 'More about listing your car',
  city: (n: string) => `List your car in ${n}`, byNeed: 'By need', byCity: 'By city', back: 'Back to the owner program'
};
