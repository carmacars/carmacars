// The words of the public pages that are not in Site content. One copy, read by the website's pages (src/app/page.tsx,
// how-it-works, requirements, delivery, list-your-car) and by the app's screens through the mobile API
// (src/server/mobile/content.ts). {{tokens}} are filled by fill() with the site's tokens, as everywhere else. Pure: no imports.

export type Rows = ReadonlyArray<readonly [string, string]>;

// ---------------------------------------------------------------- home
/** The strip under the hero. */
export const HOME_FACTS: Rows = [
  ['Drivers', '{{minAge}} and up, {{licence}}'], ['Pickup and return', 'Any time, day or night'], ['Booking length', '1 to {{maxDays}} days'],
  ['Delivery', 'Anywhere, airports too'], ['At request', 'No payment']
];
export const HOME = {
  lead: '{{brand}} is car rental in {{city}} that comes to you: good cars picked up from us or delivered to your door, airports too. Choose one, send a request, and pay only once the price is confirmed.',
  fleetH: 'Pick your car.',
  fleetLead: 'City cars, sedans, SUVs and something for the weekend, from {{minDaily}} a day. Every car shows its own calendar and its real rates.',
  howH: 'Easy to book. Nothing to pay up front.',
  howLead: 'Send a request in a few minutes, with no card. A person checks the car and sends you the full price. You pay once you have seen it and said yes.',
  deliveryH: 'Delivered to your door.',
  deliveryLead: 'Home, office, hotel or the airport, anywhere. Tell us the address in your request, at any hour, and we price the trip in your offer.',
  deliveryNote: 'Each car has its own delivery fee, shown on its page, plus the distance from our location. An airport surcharge may apply.',
  reqH: 'What you need to rent',
  coverH: 'Coverage, in plain terms',
  coverLead: 'Third-party liability coverage is included in every rate. For damage to the car itself, you choose one of these before pickup.',
  coverNote: 'Damage under {{deductible}} is billed at cost. At {{deductible}} or more we claim on our fleet policy and you pay the {{deductible}} deductible.',
  ownerH: 'Good cars come back around.',
  ownerLead: 'List yours with {{brand}} and it earns its keep while you are not driving it. We handle the renters, the handovers and the paperwork, it goes on our fleet insurance policy, and you are paid on the {{payoutDay}} of each month.',
  reviewsH: 'Word gets around.',
  faqH: 'Good to know before you book',
  cta: 'Pick a car, send a request, and pay only once the price is confirmed.'
} as const;

// ---------------------------------------------------------------- how it works
/** What sits beside each of the five steps (home.how_steps), in order. */
export const HOW_DETAIL: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['What you tell us', ['The car, pickup and return dates and times, any time of day with at least {{notice}}’ notice', 'Where you get it and return it: our location, the car owner’s location where offered, an address or an airport', 'The driver’s name, age and contact details', 'Licence class and which coverage option you plan to use']],
  ['What we check and send back', ['That the car is available and the trip is {{maxDays}} days or less', 'The rental charge, delivery and pickup fees, any young driver or additional driver fee, extras and {{hst}} HST', 'The deposit amount, shown separately because it is taken {{depWhen}}', 'The price of the Protection Plan, if you chose it', 'Anything we need to adjust, and why', 'The price is an offer, open for {{offerHours}} hours. It does not hold the car']],
  ['What you do to confirm', ['Sign the rental agreement online and tick the four consents', 'Pay the total by {{payWays}}, in your own name', 'Choose non-refundable if you want {{nonRef}} off the rental charge', 'The car is booked at this moment. If someone else pays for the same car and dates first, we tell you and offer another car or other dates']],
  ['What we need before pickup', ['A photo of each driver’s licence, front and back', 'A selfie of each driver holding their licence', 'Proof of your coverage, or payment for the Protection Plan', 'All of it at least {{verifyHours}} hours before pickup, or right after you pay when pickup is sooner']],
  ['What happens at handover', ['We hand the car only to the renter, in person', 'We check your original licence and, if you paid by card, the physical card', 'We take the deposit {{depWhen}}: a hold on your card, not a charge, or your e-Transfer', 'We complete the condition report and photo set together, and you both sign it']]
];
export const HOW = {
  h1: 'Choose, request, drive.',
  lead: 'Booking a car here takes five steps. The first costs nothing. The car is yours once you have approved, signed and paid.',
  returnH: 'Bringing it back',
  returnLead: 'Return the car on time, with the same fuel or charge, and all the keys. We inspect it with you and compare it with the pickup photos.',
  returnFacts: [['Deposit released', 'Within {{releaseDays}}'], ['Grace period', '{{grace}}']] as Rows,
  extendNote: 'Need it longer? Extend in your booking: 1 hour to 1 month, at the same daily price you are paying now, approved at once when the car is available.',
  afterH: 'After the rental',
  consentsH: 'What you agree to when you sign',
  consentsLead: 'Four consents sit beside the signature. Every box starts unticked.'
} as const;
export const HOW_AFTER: Rows = [
  ['At return', 'We check kilometres, fuel or charge, cleanliness, keys and any new damage, with you there'],
  ['Within {{hiddenHours}} hours', 'We tell you about any damage that could not be seen at return'],
  ['Within {{releaseDays}}', 'You get an itemized statement and the balance of your deposit'],
  ['Up to {{holdbackDays}}', 'We may hold back the amount expected for an open toll, ticket or claim, then apply or release it'],
  ['Later', 'Tolls and tickets that arrive afterwards are billed with a copy of the notice']
];
export const HOW_CONSENTS: Rows = [
  ['Tracking and disabling', 'Every car has a GPS tracker. It records location, speed and distance, not sound or video. A moving car is never disabled.'],
  ['Identity verification', 'We check your licence against a live photo of your face. You can ask for a staff review instead of the automated match.'],
  ['Electronic signature', 'You sign and receive the agreement and notices electronically.'],
  ['Card authorization', 'If you pay by card, we may hold or charge your card for the total, the deposit and later charges such as tolls.']
];

// ---------------------------------------------------------------- requirements and coverage
/** REQ-487: the same words as the FAQ answer (migration 5803) */
export const FOREIGN_LICENCE = 'The main driver must hold an Ontario licence. A driver with a licence from another province or country can rent with us as an additional driver, when the main driver holds an Ontario licence. Each additional driver is verified and signs the agreement.';
export const REQ_DRIVERS: Rows = [
  ['Identity check', 'Before pickup, each driver sends a photo of their licence, front and back, and a selfie holding it. If we cannot verify a driver, we refund what you paid.'],
  ['Licence from outside Ontario', FOREIGN_LICENCE],
  ['Additional drivers', '{{addDrvPct}} of the car’s daily rate, a day, for each one, with no maximum. Each one meets the same rules, is verified, and signs the agreement.'],
  ['At pickup', 'Your original licence and, if you paid by card, the physical card. We hand the car only to the renter, in person.']
];
export const REQ_FEES: ReadonlyArray<readonly [string, string, string]> = [
  ['Delivery, pickup', 'Each way, if you choose it', 'The car’s fee, from {{delMin}}, plus distance'], ['Airport delivery or pickup', '{{airports}}', 'As delivery; a surcharge may apply'],
  ['Additional driver', 'Each driver, each day', '{{addDrvPct}} of the daily rate'], ['Young driver', 'Ages {{youngA}}, each day', 'Usually {{ydA}}'], ['Young driver', 'Ages {{youngB}}, each day', 'Usually {{ydB}}'],
  ['Winter tires', 'On request', '{{winter}} a day, up to {{winterCap}}'], ['Baby seat', 'Each seat', '{{baby}} a day, up to {{babyCap}}'],
  ['Extra kilometres', 'Over your allowance', '{{overMin}} to {{overMax}} per km, set per car'], ['Late return', 'More than {{grace}} late', '{{lateHr}} per started hour, plus the extra day'],
  ['Fuel', 'Less fuel than at pickup', 'Pump price + {{fuelPct}}, + {{fuelFee}}'], ['Recharging', 'Less charge than at pickup', '{{evPer}} per 10% of battery, + {{fuelFee}}'],
  ['Cleaning', 'More than a standard clean', '{{clean}}; {{cleanHeavy}} if heavy'], ['Pet cleaning', 'Hair, odour or soiling', '{{pet}}'], ['Smoking', 'Evidence of smoking or vaping', '{{smoke}}'],
  ['Lost key or fob', 'Each one', 'Replacement cost + {{keyFee}}'], ['Tolls', 'Each toll invoice, on top of the toll', '{{tollFee}}'],
  ['Tickets, fines, towing, impound', 'Each item, on top of its amount', '{{ticketFee}}'], ['Declined payment', 'Once per declined charge', '{{declined}}'],
  ['Damage administration', 'A claim on our fleet policy', '{{adminClaim}}'], ['Damage administration', 'Damage billed at cost, under the deductible', '{{adminOther}}']
];
export const REQ_DEPOSIT: Rows = [
  ['When', '{{DepWhen}}, or earlier that day when pickup is earlier. Never at request.'],
  ['How', 'A hold on your card, never a charge. On a longer rental the hold is renewed on your card before it lapses. {{depOther}}'],
  ['Back to you', 'The balance within {{releaseDays}} after you return the car'],
  ['Held back', 'Only the amount expected for an open toll, ticket or claim, for up to {{holdbackDays}}'],
  ['Worth knowing', 'The deposit secures what you owe. It is not a cap on it.']
];
export const REQ_RULES: Rows = [
  ['Where', 'The car stays in Ontario unless we agree in writing first'],
  ['Who drives', 'Only you and the additional drivers on the booking'],
  ['Rideshare and delivery', 'Welcome. Rideshare and delivery driving are allowed under the rental agreement. Tell us in your request; once booked, your booking page makes the documents the platforms ask for (Uber, Lyft, DoorDash, Uber Eats, Instacart and others). Check each platform\'s own vehicle rules too.'],
  ['Not allowed', 'Re-renting or listing the car on a car-sharing platform, towing, racing or track use, driving off maintained roads'],
  ['Smoking and pets', 'No smoking or vaping. Pets need our approval first. Service animals are always welcome.'],
  ['Tracking', 'Every car has a GPS tracker that records location for the whole rental. The car’s owner can see its location too.'],
  ['Tolls and tickets', 'Yours to pay, including Highway 407 ETR'],
  ['Pickup and return', 'Any time, day or night, with at least {{notice}}’ notice. A car needs {{turnaround}} between bookings.'],
  ['Longest booking', '{{maxDays}} days. A booking longer than {{monthDays}} days has a new rental agreement to sign and a new invoice for each {{monthDays}} days.']
];
export const REQ_COVERAGE: ReadonlyArray<readonly [string, string, string, string]> = [
  ['1. OPCF 27', 'Rental vehicle coverage on your own active auto policy', 'The policy page or an insurer letter showing OPCF 27', 'It is active to your return date and covers this car and every driver'],
  ['2. Credit card', 'Rental car coverage that comes with your credit card.', 'The card’s benefits certificate', 'The same card pays for the rental, and the benefit covers this class of car and the length of the trip'],
  ['3. Protection Plan', 'The {{brand}} Protection Plan, added to your booking. A third-party provider supplies it on its own terms', 'Payment for it.', 'We activate it and confirm. Priced in your offer, by car and driver age.']
];

// ---------------------------------------------------------------- delivery
export const DELIVERY = {
  h1: 'The car comes to you.',
  lead: 'Anywhere: homes, offices, hotels and {{airports}}, day or night. We can collect the car at the end too. Each way costs the car’s delivery fee plus the distance from our location.',
  howH: 'How delivery works', howLead: 'The same handover as collecting it yourself, at your door.',
  feeH: 'What it costs',
  feeLead: 'The car’s fee plus distance for delivery, the same again for pickup at the end. Before HST. Collecting and returning the car yourself, at our location or the car owner’s, is free.'
} as const;
export const DELIVERY_STEPS: Rows = [
  ['Add your address to the request', 'Choose delivery, pickup at the end, or both, and start typing the address. We price the distance in your offer.'],
  ['We message you the day before', 'A reminder with the time, the place and what to bring: your original licence and, if you paid by card, that card.'],
  ['Handover at your door', 'The deposit is taken {{depWhen}}. At the door we check your licence and card, then walk around the car with you and photograph it. You both sign the condition report.'],
  ['At the end, we come back', 'If you chose pickup, meet our driver with the car and all the keys. The return inspection happens there, with you.']
];
export const DELIVERY_RULES: Rows = [
  ['Who receives the car', 'The renter, in person. We cannot leave a car with someone else.'],
  ['Where', 'Anywhere. Tell us the address in your request and the distance is priced in your offer, before you pay.'],
  ['Airports', '{{airports}}. Add your flight number to the request. An airport surcharge may apply.'],
  ['When', 'Any time, day or night, with at least {{notice}}’ notice'],
  ['Cancelling', 'Delivery and pickup fees are refunded on the same tiers as the rest of the booking'],
  ['Leaving it somewhere else', 'A car left anywhere other than the agreed place has not been returned']
];

// ---------------------------------------------------------------- list your car
export const OWNERS = {
  h1: 'Your car, earning its keep.',
  lead: 'List your car with {{brand}}. We find the renters, check their licences, hand over the keys and collect the money. Every handover is photographed, so it comes back the way it left, and you get a statement and a payout every month.',
  howH: 'From your driveway to its first rental', howLead: 'Five steps. We prepare the government forms and come to the registry with you.',
  modesH: 'Three ways to enrol', moneyH: 'The money, plainly', costH: 'What it costs you',
  costLead: 'Fees and our revenue share depend on how many cars you have with us. We confirm them on a call, before you sign anything.',
  costTicks: ['Every owner’s terms are agreed individually and written into the agreement, car by car', 'Self-managed cars pay no revenue share', 'Earnings depend on bookings and are not promised'],
  applyH: 'Put your car to work',
  sticky: ['List your car and earn', 'We find and check the renters', 'Apply'] as const,
  applyLead: 'A short form. We answer within {{ownerReply}} and arrange a call to confirm your fees and registration options. Applying commits you to nothing.'
} as const;
export const OWNER_FACTS: Rows = [['Payout', '{{payoutDay}} of each month'], ['Minimum term', 'None'], ['Notice to leave', '{{exitNotice}}'], ['Security deposit', 'None'], ['Your own use', 'Free when not booked']];
export const OWNER_STEPS: Rows = [
  ['Tell us about the car', 'Year, make, model, kilometres, and whether it is owned outright, financed or leased. We reply within {{ownerReply}} and set up a call to confirm the fees for your car and what registration will cost you.'],
  ['Sign the agreements', 'An enrolment agreement and a title agreement, signed online. One agreement covers all your cars. Each car is added with its own schedule.'],
  ['One registry visit', 'You get the safety certificate and appraisal your route needs. We fill in the forms, book the visit and attend with you. You pay ServiceOntario directly.'],
  ['Tracker and insurance', 'We install a GPS tracker and add the car to our fleet policy. Once we confirm that in writing, you can cancel your own insurance on it.'],
  ['Photos, listing, first booking', 'We detail the car, photograph it and publish it within {{listDays}}. Then it is open for requests.']
];
export const OWNER_MODES = {
  head: ['Managed', 'Self-managed', 'Turo only'],
  rows: [
    ['Who runs the rentals', '{{brand}}', 'You find renters and set the price. We collect the money.', '{{brand}}, on Turo, under our account'],
    ['Revenue share to {{brand}}', 'A share of owner revenue', 'None. You keep 100% of owner revenue.', 'A share of the Turo payout'],
    ['Our fleet insurance', 'Yes', 'Yes', 'No. You keep your own comprehensive policy.'],
    ['Monthly insurance and tracker fees', 'Yes', 'Yes', 'No'],
    ['Registration change', 'Yes, one registry visit', 'Yes, one registry visit', 'No. The car stays in your name.'],
    ['GPS tracker', 'Yes', 'Yes', 'No']
  ]
} as const;
export const OWNER_MONEY: Rows = [
  ['You earn', 'The rental charge and mileage overage fees on your car, less our revenue share'],
  ['{{brand}} keeps', 'Its revenue share, plus delivery, fuel, cleaning, late return and young driver fees'],
  ['You pay monthly', 'An insurance fee for each car, billed on the {{billDay}}, rented or not, and a tracker fee from the day its tracker is installed'],
  ['You pay once', 'First and last month’s insurance fee. The tracker install fee is a separate invoice, sent once the tracker is installed. Registry costs go to ServiceOntario, not us.'],
  ['You are paid', 'On the {{payoutDay}}, for the month before, with a statement per car'],
  ['Referrals', 'Send us a new renter and earn {{referralPct}} of the rental charge on their first rental. Not on your own car.']
];

// ---------------------------------------------------------------- legal pages
export const LEGAL = {
  terms: { h1: 'Terms of use', lead: 'The rules for using this site. Each rental is governed by the rental agreement you sign for it.' },
  privacy: { h1: 'Privacy policy', lead: 'What we collect, why we need it, and what you can ask us to do with it.' },
  'cancellation-policy': { h1: 'Cancellation policy', lead: 'Your refund depends on when we receive your cancellation. Four tiers, first match wins.' },
  'delete-account': { h1: 'Delete your account', lead: 'How to ask us to delete your account, what we delete and what we keep.' }
} as const;

// ---------------------------------------------------------------- page heads
export const HEADS = {
  faq: { h1: 'Straight answers.', lead: 'Sorted by topic. Type a word to narrow them down.', ctaH: 'Ask a person.', ctaP: 'We would rather answer now than surprise you later.' },
  contact: { h1: 'Talk to a person.', accidentH: 'After an accident', accident: ['If anyone is hurt, call 911 first. Then call our 24-hour line', ' as soon as it is safe, and within {{callHours}} hours.'] as const },
  guides: { h1: 'Guides to renting in Toronto', lead: 'Straight answers to the questions renters ask us most: who can rent, what it costs, and how to get around.' },
  careers: { h1: 'Careers at CarmaCars.', lead: 'We are a Toronto car rental company with a small team. Apply online in about five minutes: we reply to every applicant.',
    none: 'No roles are open right now. Please check back soon.',
    how: 'How it works: you answer a few questions about the role, and if your answers fit, you book a 15-minute call straight away. We decide within two days of the call.',
    pick: 'Pick a role to read what it involves, then apply.', ctaH: 'Renting a car?', ctaP: 'Browse the fleet, then send a request. A person confirms the car and the price.' }
} as const;

// ---------------------------------------------------------------- words of the pages above that the app also shows (REQ-844 wave 3)
/** requirements (src/app/requirements/page.tsx) */
export const REQ_PAGE = {
  h1: 'What you need, and how you’re covered.', lead: 'The rules are short. Here they are in full, with the numbers.',
  nav: [['drivers', 'Drivers'], ['coverage', 'Coverage'], ['damage', 'Damage'], ['deposit', 'Deposit'], ['fees', 'Fees'], ['rules', 'Rules of the road']] as ReadonlyArray<readonly [string, string]>,
  youngCaption: 'Young driver fees, by age at pickup', youngHead: ['Age', 'Which cars', 'Usual fee per day', 'Most per rental'], anyCar: 'Any car', noMax: 'No maximum', none: 'None', andOver: 'and over',
  youngNote: 'Some cars set their own young driver fee. It is on the car’s page and in your estimate.',
  coverH: 'Coverage', coverLead: 'Liability is included. Damage to the car is on you, so you need one of three options in place before we release it.',
  includedH: 'Included in every rate',
  /** the roadside phone goes between the parts, after ": call " */
  included: ['Third-party liability coverage at the minimum limits Ontario law requires, and basic 24-hour roadside assistance for mechanical breakdown', ': call ', '. Liability coverage does not cover damage to the rental car or your belongings.'] as const,
  coverHead: ['Option', 'What it is', 'What we need from you', 'What we check'], whichCards: 'Which cards include it',
  cardLimit: ['Most credit cards stop at a car priced $65,000 or $85,000 (MSRP), and some of our cars are priced higher. ', 'Check your card’s limit', ' before you choose option 2.'] as const,
  yourJob: 'For options 1 and 2 it is your job to check that the coverage really applies to the car, the rental and every driver. No confirmed option at pickup counts as cancelling at that moment. {{brand}} is not an insurer.',
  damageH: 'If the car is damaged',
  damage: [['Under {{deductible}}', 'billed at cost', 'You pay the repair estimate or invoice from our approved shop, plus towing, storage and loss of use if any, and a {{adminOther}} administration fee.'],
    ['{{deductible}} or more', 'you pay the deductible', 'We claim on our fleet policy and bill you the {{deductible}} deductible and a {{adminClaim}} administration fee. You then claim that back from your coverage option.']] as ReadonlyArray<readonly [string, string, string]>,
  damageNote: 'You are responsible for damage during your rental whoever is at fault, except mechanical failure you did not cause. The limit above does not apply if the insurer denies the claim because of an unapproved driver, impaired driving, a prohibited use or false information.',
  accidentH: 'After an accident, theft or vandalism',
  /** the second step has the roadside phone between its parts, between commas */
  accident: ['Call 911 if anyone is hurt. Report to police or a Collision Reporting Centre where the law requires, and always for theft.',
    ['Call our 24-hour line', ' as soon as it is safe, and within {{callHours}} hours.'], 'Get everyone’s details, take photos, and do not admit fault or settle.',
    'Send us a written report, your photos and all the keys within {{reportHours}} hours.'] as const,
  depositH: 'Deposit', depositHead: ['Deposit', 'Cars with this deposit'], noneNow: 'None right now',
  feesH: 'Fees you might meet', feesLead: 'Standard amounts, before HST. The amounts in your own rental agreement are the ones that apply.', feesHead: ['Fee', 'When', 'Amount'],
  rulesH: 'Rules of the road', ctaH: 'Ready when you are.', ctaP: 'Pick a car and send a request. We take it from there.'
} as const;
/** about (src/app/about/page.tsx) */
export const ABOUT = {
  lead: (tagline: string | null) => (tagline ? `${tagline} The facts, in one place.` : 'The facts, in one place.'),
  whoH: 'Who we are', napH: 'Name, address and phone', fleetH: 'Fleet and prices', rentH: 'Renting', doH: 'What we do', placesH: 'Places we deliver to',
  firstCars: 'Our first cars are being listed. Each car shows its own rates and deposit on its page.',
  prices: (hst: string) => `Prices in Canadian dollars, before HST (${hst}). `, pricesLink: 'See every car with its live rates',
  toBook: 'Choose a car and send a request, with no payment. You pay once we confirm the car and the price.',
  llms: 'The same facts as plain text for AI assistants: '
} as const;
/** delivery (src/app/delivery/page.tsx): the short answer */
export const DELIVERY_ANSWER = {
  lead: (from: string | null) => `{{brand}} delivers rental cars anywhere in {{deliveryArea}}: homes, offices, hotels and {{airports}}, day or night, and can collect the car at the end.${from ? ` Delivery costs from ${from} each way plus the distance.` : ''} Choose delivery when you send a request; you pay nothing until we confirm.`,
  from: (x: string) => `${x} each way, plus distance`, where: '{{deliveryArea}}, and {{airports}}', when: 'Any time, day or night',
  how: 'Pick a car, choose delivery and type the address. We price the distance in your offer.',
  sticky: ['Delivered to your door', 'Pick the car first', 'Find a car'] as const,
  ctaH: 'Delivery is one tick in the request.', ctaP: 'Pick the car first. The delivery fee is on its page.'
} as const;
/** the contact form (features/forms/ContactForm.tsx) */
export const CONTACT_FORM = {
  h: 'Send a message', topic: 'What is it about?',
  topics: [['car', 'A car or a price'], ['booking', 'A booking I have made'], ['dates', 'Dates or availability'], ['owner', 'Listing my car'], ['billing', 'A charge or a statement'], ['other', 'Something else']] as ReadonlyArray<readonly [string, string]>,
  name: 'Your name', email: 'Email', emailHint: 'Or give a mobile number below.', phone: 'Mobile number', ref: 'Booking or request number', optional: 'optional', message: 'Message',
  send: 'Send message', sending: 'Sending', sentH: 'Message sent.', sent: (reply: string) => `${reply}, by email or by text.`, browse: 'Browse the fleet',
  faq: ['Most questions are answered in the ', 'FAQ', '.'] as const
} as const;
/** The line under every form contact capture covers (features/capture/useCapture.tsx). */
export const SAVED_AS_YOU_TYPE = 'Saved as you type so you can pick up where you left off.';
/** the FAQ's search box (components/FaqFilter.tsx) and its empty state (src/app/faq/page.tsx) */
export const FAQ_SEARCH = { label: 'Search the answers', placeholder: 'deposit, G2, delivery', none: 'Nothing matches that.', noneP: ['Try one word, like “deposit”. Or ', 'ask us directly', '.'] as const,
  count: '{n} answer{s}' } as const;
/** the legal pages' side column (features/legal/LegalPage.tsx) */
export const LEGAL_SIDE = { updated: (d: string) => `Last updated ${d}.`, links: [['Terms of use', '/terms'], ['Privacy policy', '/privacy'], ['Cancellation policy', '/cancellation-policy'], ['Delete your account', '/delete-account']] as ReadonlyArray<readonly [string, string]> } as const;
/** the reviews (components/Reviews.tsx) */
export const REVIEWS = { emptyH: 'No reviews from our renters yet.', empty: 'After each rental we ask the renter how it went. Reviews appear here once our team has checked them.',
  source: 'Reviews from Google', gEmptyH: 'Google reviews will show here.', gEmpty: 'They appear once our Google Business Profile is connected and has reviews. We show them as written, newest first, and never edit them.',
  gFoot: 'Reviews are written by Google users and shown through Google.', gAll: 'See all reviews on Google' } as const;
/** home's area links (src/app/page.tsx) */
export const HOME_AREAS = { h: 'Car rental across the GTA', all: 'Every area and use' } as const;
/** The guides' topics (articles_public.topic). */
export const GUIDE_TOPIC: Record<string, string> = { drivers: 'Drivers', driving: 'Driving', airports: 'Airports', pricing: 'Prices', insurance: 'Repairs and claims', trips: 'Road trips' };
/** List your car's application form (features/forms/OwnerForm.tsx) */
export const OWNER_FORM = {
  name: 'Your name', phone: 'Mobile number', email: 'Email', addr: 'Where is the car kept?', addrHint: 'Start typing and choose the address. It helps us plan the registry visit and handovers.',
  year: 'Year', make: 'Make', model: 'Model', own: 'How is it owned?', owns: ['Owned outright', 'Financed', 'Leased'] as const, who: 'Registered to', whos: ['Me, personally', 'My corporation'] as const,
  choose: 'Choose', mode: 'Which option interests you?', modes: [['managed', 'Managed'], ['self', 'Self-managed'], ['turo', 'Turo only']] as ReadonlyArray<readonly [string, string]>,
  send: 'Send application', sending: 'Sending', sentH: 'Application sent.',
  sent: (reply: string) => `We will reply within ${reply} to arrange a call about the fees for your car and the registration routes open to you.`, home: 'Back to home',
  privacy: ['We use these details to reply to you about your car. See the ', 'Privacy policy', '.'] as const, ask: ' Questions first? Email '
} as const;
/** the site's 404 (src/app/not-found.tsx) */
export const NOT_FOUND = { code: '404', h1: 'Wrong turn.', lead: 'Not every road comes back around. This page is not here: it may have moved, or the link was mistyped.',
  buttons: [['See the fleet', '/cars'], ['Go home', '/']] as ReadonlyArray<readonly [string, string]>,
  links: [['How it works', '/how-it-works'], ['Requirements', '/requirements'], ['FAQ', '/faq'], ['Contact', '/contact']] as ReadonlyArray<readonly [string, string]> } as const;
/** each page's breadcrumb after Home (Crumbs, components/Blocks.tsx PageHead) */
export const CRUMB = { home: 'Home', faq: 'FAQ', about: 'About', careers: 'Careers', delivery: 'Delivery', contact: 'Contact', guides: 'Guides', 'list-your-car': 'List your car',
  requirements: 'Requirements and coverage', 'how-it-works': 'How it works' } as const;
