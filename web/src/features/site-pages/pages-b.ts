// The words of the public pages of REQ-844 slice 1 group B that were written inline in their page.tsx: the web page and
// the app's page blocks (web/src/server/mobile/content-seo-b.ts) both read them, so the app shows the site's exact words.
// No imports: values that come from the database are passed in.

export const CHAUFFEUR = {
  h1: 'A driver, by the hour.',
  lead: 'A professional chauffeur and a luxury car or van for weddings, airport runs, nights out and business in {{city}}. Two hours minimum.',
  answer: (brand: string, city: string, low: string, minHours: number, phone: string | null) =>
    `${brand} offers chauffeur service in ${city}: a professional driver with a luxury car or van, from ${low} an hour before HST, ${minHours} hours minimum. Request online with no payment${phone ? ` or call ${phone}` : ''}.`,
  rows: (vehicles: string, low: string, minHours: number): Array<[string, string]> => [['Vehicles', vehicles], ['Price from', `${low} an hour for 3 hours or more, before HST`], ['Minimum', `${minHours} hours`],
    ['How to book', 'Send a request with the date, time and route. We confirm the vehicle and the price before you pay.']],
  listH: 'Vehicles and hourly rates',
  request: 'Request a chauffeur',
  passengers: (n: number, rental: boolean) => `Up to ${n} passengers${rental ? ', also for rent' : ', with a chauffeur'}`,
  rate2: '2 hours', rate3: '3 hours or more', anHour: 'an hour',
  driveIt: 'Drive it yourself: ',
  requestThis: 'Request this vehicle',
  fine: 'Rates are before HST. Guideline rates; final price confirmed after review. Two hours are charged at the 2-hour rate, three hours or more at the 3+ hour rate for every hour.',
  howH: 'How it works',
  steps: [['Send a request', 'The vehicle, the date and start time, the hours, where we pick you up and drop you off. No payment to ask.'],
    ['We confirm and quote', 'We check the vehicle and the driver for your time and send the quote by email.'],
    ['Your chauffeur arrives', 'On time, at the pickup address, for the hours you booked. Extra time is added by the hour.']] as Array<[string, string]>,
  requestH1: 'Request a chauffeur.',
  requestLead: 'Two hours minimum. We confirm the vehicle and the driver, then send your quote.'
} as const;

export const CARD_COVERAGE = {
  h1: 'Credit cards with rental car coverage.',
  lead: 'Coverage option 2: the damage coverage some credit cards include. Here is what each card allows, so you can check yours before you book.',
  firstH: 'Check the car’s value first',
  limitsTitle: 'Most cards stop at $65,000 or $85,000',
  limitsBody: 'Credit card coverage only applies to a car priced under the card’s limit: its manufacturer’s suggested retail price (MSRP) for its model year and trim, before taxes. Many luxury cars, including many Mercedes-Benz models, are priced above these limits, and some makes (Porsche, for example) are excluded outright by many cards. If the car you want is over your card’s limit, choose ',
  limitsLink: 'OPCF 27 on your own auto policy',
  limitsTail: ' or the CarmaCars Protection Plan instead.',
  at65: 'Canadian cards in this list stop at $65,000 MSRP',
  at85: 'stop at $85,000 MSRP',
  reach: (names: string) => `reach $100,000${names ? `: ${names}` : ''}`,
  askValue: 'Not sure what the car is priced at? Ask us for its model year and trim before you book, and we will tell you.',
  listH: 'The cards',
  confirmTitle: 'Confirm with your card issuer before you rent',
  confirmBody: 'This list is a summary to help you check, not a promise of coverage. Benefits change, and only your card’s issuer and its insurer decide a claim. CarmaCars does not decide claims and is not an insurer. Call the number on the back of your card and ask about a rental from a rental company in Ontario, for this car and these dates.',
  checked: (on: string | null) => `${on ? `Last checked ${on}. ` : ''}“In the issuer’s document” means we read the numbers in the issuer’s own guide that day; “Unverified” means they come from a published summary and the issuer’s guide may differ. Holding a card issued in the US? Check that it covers rentals in Canada.`,
  checkH: 'Before you rent',
  checkLead: 'What most cards ask of you, and what we check.',
  checklist: [
    ['Pay the whole rental with that card.', 'It must be a credit card in your name, not a debit or prepaid card, and the same card pays for the booking.'],
    ['Decline other damage waivers only if your card’s terms say so.', 'Most benefits apply only when you decline the rental company’s collision or loss damage waiver.'],
    ['Check the car and the dates.', 'The car must be under the card’s value limit and not an excluded type or make, and the rental no longer than the card allows (often 31 or 48 days, counted from the first day).'],
    ['Bring proof of coverage.', 'Ask your issuer for a letter or the benefits certificate that shows rental car damage coverage, and add it to your booking before pickup.'],
    ['Keep the paperwork.', 'If the car is damaged, you pay what your rental agreement says, then claim it from your card’s coverage with the rental agreement, the receipt and the damage report.']] as Array<[string, string]>,
  p2p: 'Cards usually exclude rentals from peer-to-peer marketplaces where you rent a private person’s car. You rent from CarmaCars, under CarmaCars’ rental agreement; still ask your issuer to confirm that a CarmaCars rental qualifies. See every coverage option on ',
  p2pLink: 'Requirements and coverage',
  faqH: 'Questions',
  ctaH: 'Found your card?',
  ctaP: 'Pick a car and send a request. Choose option 2, and we check your card before pickup.'
} as const;

export const SERVICES = {
  kicker: 'Services',
  h1: (brand: string) => `Everything ${brand} does`,
  lead: (brand: string, city: string) => `${brand} rents cars in ${city}, delivers them, drives you, lists and manages owners' cars, and sells a GPS tracker with a kill switch for your own car. Each service, its price and its pages are below.`,
  trust: ['No payment to request', 'A person confirms every booking', 'Delivery across the area', 'Every fee shown before you pay'],
  addonsFine: 'Add-on prices are before HST and can depend on the car; your offer shows the exact line.',
  addonsGo: 'Pick a car and add them',
  unit: { per_day: 'a day', per_hour: 'an hour', per_trip: 'for the rental' } as Record<string, string>,
  ctaH: 'Pick a car, send a request.',
  ctaP: 'No payment until we confirm the car and the price.'
} as const;

export const PLACE_DATA = {
  h1: 'Place data',
  lead: 'The cities, towns, neighbourhoods, airports and landmarks named on our place pages, their map positions and the links between them come from these sources.',
  geonames: 'Countries, provinces and states, regions, cities, airports and landmarks from the GeoNames geographical database, licensed under Creative Commons Attribution 4.0.',
  osm: (email: string | null) => `Neighbourhoods, towns and villages from © OpenStreetMap contributors, available under the Open Database Licence (ODbL). Our places database is a derived database: you can ask for a copy of it under the same licence by writing to ${email ?? 'us'}.`,
  census: 'US cities and towns are checked against the Census Bureau\'s Gazetteer files, which are in the public domain.',
  ours: 'Distances are straight-line distances from our location in Toronto. Delivery prices come from our own rates. A place page never means we have a location there: CarmaCars has one location, in Toronto.',
  more: 'Car rental by place'
} as const;

export const GIFT = {
  h1: 'Give the keys.',
  lead: (min: string, max: string) => `A CarmaCars gift card for any rental, from ${min} to ${max}, or a car for the days you choose. Emailed with your message, on the day you pick.`,
  points: ['It never expires, and the balance carries over: what is not used stays on the card.',
    'It pays the rental, its fees and the HST. The refundable deposit is held on the driver\'s own card.',
    'A gifted rental is a credit for that car and those days, in the account with the email you give, usable on any car.'],
  balance: (amount: string) => `You have ${amount} on your gift cards. `,
  seeThem: 'See them',
  pausedTitle: 'Gift cards are paused for a short while',
  pausedBody: 'They are paid by card, and card payments are paused. Contact us and we arrange one by e-Transfer.',
  fine: 'No HST is charged on a gift card itself: HST is charged on the rental it pays for. Gift cards are not refundable for cash, except where the law requires it. Questions: contact us.'
} as const;

export const PARTNER_HUB_WORDS = {
  h1: 'The partner program for car rental companies',
  lead: (brand: string) => `${brand} lists partner rental cars and takes the bookings. There is no listing fee: ${brand} keeps a commission of each rental it books. Rental companies in any US state or Canadian province can apply.`,
  apply: 'Apply to be a partner',
  intentsH: 'What rental companies look for',
  countryH: (c: 'CA' | 'US') => (c === 'CA' ? 'Canada: every province and territory' : 'United States: every state'),
  allOf: (name: string) => `All of ${name}`,
  applyH1: 'Apply to be a rental partner',
  applyLead: 'Tell us about your company and your cars. A person reads every application and replies by email. Applying costs nothing and commits you to nothing.'
} as const;

export const NOTES_WORDS = { h1: 'Notes from CarmaCars', lead: 'How things work here, in plain words.', none: 'The first notes are being written. Until then:' } as const;

export const ROLE = {
  glance: 'At a glance', where: 'Where', type: 'Type', pay: 'Pay',
  applyNow: 'Apply now', minutes: 'About five minutes. If your answers fit, you book a 15-minute call right away.',
  duties: 'What you do', needs: 'What you need', hours: 'Hours', payH: 'Pay', test: 'The paid test', howH: 'How we hire',
  how: (remote: boolean, test: boolean): Array<[string, string]> => [['Apply online.', 'A few questions about the role, about five minutes.'],
    ['Book a call.', `If your answers fit, you pick a 15-minute call${remote ? ' (we show Toronto and Manila time)' : ''}.`],
    ['Talk to us.', test ? 'Then the short paid test.' : 'We decide within two days and write to everyone.']],
  applyFor: 'Apply for this role',
  filledLead: 'This role is filled. Thank you for your interest.',
  salesH: 'Join us in Sales instead',
  seeRoles: 'See the roles we are hiring for',
  applyH1: (title: string) => `Apply: ${title}`,
  applyLead: (pay: string, where: string) => `About five minutes. ${pay}. ${where}.`
} as const;

export const TRACKER_PRODUCT = {
  kicker: 'GPS tracker and kill switch',
  h1: 'GPS tracker and kill switch for your car',
  lead: ['Live GPS', 'Kill switch', 'Remote lock'],
  own: { h: 'How it works', p: 'From the list to a car you can see.', steps: [['Join the waitlist', 'Your email and the number of cars. Nothing is charged.'], ['We confirm your price', 'In writing, for your cars, before anything is billed.'],
    ['We install it', 'Out of sight, and we check that it works.'], ['You see your car', 'Live on the map, with the kill switch, the locks and the alarm on your phone.']] as Array<[string, string]> },
  compare: (name: string, brand: string) => ({ caption: 'What you get compared with other ways to protect a car', head: ['', name, 'Plug-in OBD tracker', 'Bluetooth tag', 'Hidden toggle kill switch'],
    rows: [['Live GPS location', 'Yes', 'Yes', 'Only near a phone on its network', 'No'], ['Remote kill switch (starter interrupt)', 'Yes', 'No', 'No', 'By hand, at the car'], ['Remote door locking', 'Yes', 'No', 'No', 'No'],
      ['Alarm from your phone', 'Yes', 'No', 'A beep at the tag', 'No'], ['Trip history with times and route', 'Yes', 'On some', 'No', 'No'], ['Installed out of sight', `Yes, by ${brand}`, 'Plugs into a visible port', 'Hidden by you', 'By an installer']] }),
  placesTitle: 'Tracker install near you',
  installKicker: 'Installation',
  installH1: 'GPS tracker and kill switch installation near you',
  installAnswer: (brand: string, name: string, city: string, install: string | null) => `${brand} installs the ${name} for car owners in ${city} and the cities around it. The install is ${install ? `${install} once per car` : 'quoted for your car'}: the tracker goes in out of sight and we check the location, the starter interrupt, the locks and the alarm before the car goes back out.`,
  installOwn: { h: 'How the install goes', p: 'One visit per car.', steps: [['We agree the day and place', 'Tell us where the car is when you join the waitlist.'], ['The tracker goes in', 'Out of sight, wired to the starter.'],
    ['We test it with you', 'Location, starter interrupt, locks and alarm, on your phone.'], ['The car goes back out', 'Tracked from that minute.']] as Array<[string, string]> },
  installLead: ['Installed', 'Kill switch', 'Live GPS'],
  installPlaces: 'Find your city',
  installNone: 'Tell us your city on the form and we confirm the install for you.'
} as const;

/** /trackers/install/<place>: p is the place, km the straight-line distance, reach whether we serve it; the price words come in. */
export const TRACKER_PLACE = {
  kicker: (name: string) => `Install in ${name}`,
  h1: (name: string) => `GPS tracker and kill switch install in ${name}`,
  answer: (x: { brand: string; product: string; name: string; region: string; km: number | null; price: string; everyone: string }) =>
    `${x.brand} installs the ${x.product} for car owners in ${x.name}, ${x.region}${x.km !== null ? `, about ${x.km} km from us` : ''}. Live GPS, a remote kill switch, door locking and an alarm. ${x.price}. ${x.everyone}.`,
  own: (name: string, reach: boolean) => ({ h: `How an install in ${name} goes`, p: reach ? `${name} is inside the area we serve.` : `${name} is outside the area we drive to today: you bring the car to us, or we tell you when we come your way.`,
    steps: [['Tell us where the car is', `Join the waitlist with ${name} as your city.`], ['We agree the day and place', reach ? `In ${name} or at our location, whichever suits you.` : 'At our location.'],
      ['The tracker goes in', 'Out of sight, wired to the starter, and tested with you.'], ['Your car is on the map', 'From that minute, on your phone.']] as Array<[string, string]> }),
  faq: (x: { name: string; reach: boolean; km: number | null; install: string | null; price: string; hst: string; available: boolean; launchNote: string }) => [
    { question: `How much is a GPS tracker install in ${x.name}?`, answer: `${x.install ? `${x.install} once per car` : 'The install is quoted for your car'}. ${x.price}. Prices are before ${x.hst} HST.` },
    { question: `Do you come to ${x.name}?`, answer: x.reach ? `Yes. ${x.name} is inside the area we serve${x.km !== null ? `, about ${x.km} km from us` : ''}. We agree the place with you.` : `${x.name} is beyond the area we drive to today. Bring the car to us, or join the waitlist and we tell you when we come your way.` },
    { question: 'Can I book an install today?', answer: x.available ? 'Yes. Send the order request and we agree the day.' : `${x.launchNote}. Join the waitlist or pre-order: you hear first, and nothing is charged until we confirm your install.` },
    { question: 'What does the tracker do?', answer: 'It shows the car live on a map, keeps a parked car from being started (a starter interrupt), locks and releases the doors, sounds the alarm, and keeps each trip with its route and times.' }],
  near: (name: string) => `Near ${name}`,
  link: (name: string) => `Tracker install in ${name}`,
  glanceH: (name: string) => `${name} at a glance`,
  glance: (x: { name: string; region: string; km: number | null; reach: boolean; airport: string | null; price: string; monthly: string; install: string | null }): Array<[string, string | null]> => [
    ['Place', `${x.name}, ${x.region}`], ['Distance from us', x.km !== null ? `About ${x.km} km in a straight line` : null], ['Inside the area we serve', x.reach ? 'Yes' : 'You bring the car to us'],
    ['Nearest airport', x.airport], ['The tracker', x.price], ['Monthly service', x.monthly], ['Install', x.install ? `${x.install} once per car` : null]]
} as const;
