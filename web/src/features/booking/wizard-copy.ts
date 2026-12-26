// The words of the request form (/book, /book/[slug]), once for the website's RequestWizard and the app's request screens
// (REQ-844). No imports: the app reads this file as it is. Field checks and their messages stay in schema.ts (the server
// runs them for the app through the mobile API's book.check).
export const STEPS = [['Dates', ' and delivery'], ['Driver', ' details'], ['Licence', ' and coverage'], ['Add-ons', ' for your trip'], ['Review', ' and send']] as const;
export const WIZ = {
  crumb: 'Fleet', title: 'Request to book',
  stepOf: (n: number, of: number) => `Step ${n} of ${of}`, saved: 'Saved', startOver: 'Start over', done: ', done. Edit',
  kept: 'We kept your place', keptBody: 'Your earlier answers are filled in. Change anything you like.',
  notSent: 'Not sent yet',
  // step 1
  s1: 'Your dates', car: 'Car', chooseCar: 'Choose a car', yearLater: 'Year confirmed when you book.',
  dates: 'Pickup and return dates', datesHint: (maxDays: string) => `Tap the pickup date, then the return date. Hatched days are already booked. One booking covers up to ${maxDays} days.`,
  pickupTime: 'Pickup time', returnTime: 'Return time',
  timesHint: (notice: string, turnaround: string) => `Any time, day or night, with at least ${notice}’ notice. Each car needs ${turnaround} between bookings, so a day next to another booking may only be free for part of it.`,
  whereGet: 'Where do you want to get the car?', whereReturn: 'Where will you return it?',
  ours: 'At our location', noCharge: 'No charge', oursBody: 'We send the address with your offer.',
  owner: 'At the car owner’s location', ownerBody: 'Offered for this car. We send the address with your offer.',
  deliverTo: 'Deliver it to an address', pickFrom: 'Pick it up from an address', plusDistance: (fee: string) => `+${fee} plus distance`, carFee: 'the car’s fee',
  deliverBody: 'Home, office or hotel, anywhere. We hand it over in person.', pickFromBody: 'Leave it with our driver instead of bringing it back.',
  deliveryAddress: 'Delivery address', pickupAddress: 'Pickup address', optional: 'optional',
  sameAddress: 'Leave empty if it is the same as the delivery address.', typeAddress: 'Start typing and choose your address.',
  airport: 'At the airport', airportBody: (names: string) => `${names}. An airport surcharge may apply.`, airportLabel: 'Airport', chooseAirport: 'Choose an airport', flight: 'Add your flight number in the notes on step 3.',
  // REQ-1442: an insurance replacement shows no price anywhere on the form
  airportBodyNoPrice: (names: string) => `${names}.`, ageHintNoPrice: (minAge: string) => `Drivers must be ${minAge} or older at pickup.`,
  driversHintNoPrice: (licence: string) => `Each one needs a ${licence} licence and signs the agreement.`,
  addonsHintNoPrice: 'Optional extras for your trip. Anything that needs our confirmation is confirmed with you.',
  toDriver: 'Continue to driver details',
  // step 2
  s2: 'The driver', fromProfile: 'Filled in from your profile', fromProfileBody: 'Check each detail and change anything that is out of date.', yourProfile: 'Your profile', toUpdate: 'To update:',
  first: 'First name', last: 'Last name', email: 'Email', emailHint: (optional: boolean) => (optional ? 'We send the confirmed price here. You can also add it before you pay.' : 'We send the confirmed price here.'),
  mobile: 'Mobile number', mobileHint: 'For questions about this request only.', change: 'Change',
  dob: 'Date of birth', month: 'Month', day: 'Day', year: 'Year', ageHint: (minAge: string) => `Drivers must be ${minAge} or older at pickup. Age sets the young driver fee.`,
  drivers: 'Additional drivers', driversHint: (pct: string, licence: string) => `${pct} of the car’s daily rate, a day, for each one. Each one needs a ${licence} licence and signs the agreement.`,
  fewer: 'Fewer additional drivers', more: 'More additional drivers', onFile: 'Drivers on your profile:', add: (n: string) => `Add ${n}`, driverN: (n: number) => `Additional driver ${n}`, removeDriver: 'Remove this driver',
  heard: 'How did you hear about us?', chooseOne: 'Choose one', back: 'Back', toLicence: 'Continue to licence',
  // step 3
  s3: 'Licence and coverage', licenceOnFile: (w: string) => `Licence on your profile: ${w}.`, updateBefore: ' Update it before pickup.', home: (w: string) => `Home address: ${w}.`,
  licClass: 'Licence class', ontario: (c: string) => `Ontario ${c}`, other: 'Something else',
  licHint: 'Licences from outside Ontario are reviewed by a person before we confirm. No photos yet: we ask for your licence after you approve the price.',
  issuer: 'Where was it issued?', issuerPh: 'Quebec, New York, United Kingdom',
  included: 'Insurance included', includedBody: (noCard: boolean) => `This car comes with its insurance: no personal auto policy, OPCF 27 or credit card coverage needed.${noCard ? ' No credit card needed either: a debit card in your name is accepted.' : ''}`,
  covered: 'How will the car be covered?', coveredHint: 'Liability coverage is included. This is about damage to the car. You can change your choice any time before pickup.',
  cov: (brand: string): Record<string, string> => ({ '1': 'Option 1: OPCF 27 on my own auto policy', '2': 'Option 2: my credit card rental coverage', '3': `Option 3: buy the ${brand} Protection Plan, priced in your offer` }),
  covBody: { '1': 'You will send the policy page or an insurer letter showing OPCF 27.', '2': 'You will pay with that card and send its benefits certificate. Most cards stop at a car priced $65,000 or $85,000.', '3': 'Priced in your offer, for your car and the driver’s age. We send the Protection Plan’s terms before you buy.' } as Record<string, string>,
  // REQ-1171: an insurance replacement (the renter had an accident): the insurer sets the rate, so no price is shown
  insTitle: 'Insurance replacement: I had an accident', insBody: 'Your insurer pays for the rental. We confirm it with them, so you see no price here.',
  insIncluded: 'This is an insurance replacement: I had an accident', insInsurer: 'Your insurance company', insClaim: 'Claim number (if you have it)',
  insAdjuster: 'Adjuster name (optional)', insAdjPhone: 'Adjuster phone (optional)', insAdjEmail: 'Adjuster email (optional)',
  insAtFault: 'Were you at fault?', insDrivable: 'Can your car be driven?', yes: 'Yes', no: 'No', notSure: 'Not sure',
  insPrice: 'Your insurer sets the rate. We confirm it with them; you see no price and pay nothing for the rental here.',
  whichCards: 'Which cards include it', planNot: 'The Protection Plan is not offered for this car: choose your own policy with OPCF 27, or credit card coverage.',
  whichCard: 'Which credit card will you pay with?', loadingCards: 'Loading the cards', chooseCard: 'Choose your card', notOnList: 'Not on the list? Then credit card coverage cannot be used: choose OPCF 27 or the Protection Plan.',
  cardNo: (m: string) => `${m} Credit card coverage needs a card on our list that covers this car: choose OPCF 27 on your own auto policy, or the Protection Plan.`,
  type: 'Booking type', standard: 'Standard', standardBody: (cEarly: string, c2: string) => `Cancel ${cEarly} hours or more before pickup for ${c2} back.`, tiers: 'All tiers',
  nonRef: (pct: string) => `Non-refundable, ${pct} off the rental charge`, nonRefBody: 'Cheaper, but no refund if you cancel, miss pickup or return early.', nonRefLater: (days: number | undefined) => `Only when you book at least ${days} days before pickup.`,
  notes: 'Anything we should know?', notesPh: 'Flight number, a trip outside Ontario, a pet coming along', notesHint: 'Trips outside Ontario and pets need our approval first, so mention them here.',
  toAddons: 'Continue to add-ons',
  // step 4
  s4: 'Add-ons', addonsHint: 'Optional extras for your trip. The estimate shows the price as you choose. Anything that needs our confirmation is confirmed in your offer.',
  carFirst: 'Choose a car first.', noAddons: 'No add-ons are offered for this car.', review: 'Review request', hours: 'Hours', hoursN: (h: number) => `${h} hours`,
  // step 5
  s5: 'Check it and send', edit: 'Edit',
  rows: { car: 'Car', pickup: 'Pickup', ret: 'Return', driver: 'Driver', contact: 'Contact', messages: 'Messages', drivers: 'Additional drivers', licence: 'Licence', coverage: 'Coverage', card: 'Card', type: 'Booking type', addons: 'Add-ons' },
  none: 'None', atPickup: (a: number) => `, ${a} at pickup`, licOther: (w: string) => `Other (${w}), for review`, licOntario: (c: string) => `Ontario class ${c}`,
  covIncluded: 'Insurance included with the car', cardRow: 'No credit card needed: a credit or debit card in your name',
  typeNonRef: (pct: string) => `Non-refundable, ${pct} off the rental charge`, typeStd: 'Standard, refund by cancellation tier',
  place: { deliveredTo: 'delivered to', pickFrom: 'we pick it up from', yourAddress: 'your address', at: (n: string) => `at ${n}`, owner: 'at the car owner’s location', ours: 'at our location' },
  promo: 'Promo code', promoHint: 'One code per booking. It comes off the rental charge.', promoApplied: (code: string, off: string) => `Code ${code} applied: ${off} off the rental charge.`,
  savedDiscount: 'Use a saved discount', endsToday: 'ends today', daysLeft: (n: number) => `${n} ${n === 1 ? 'day' : 'days'} left`,
  instantWhat: 'What Book instantly does', instantWhatBody: (cardsOff: boolean) => `The car is yours at the website price as soon as you sign and pay${cardsOff ? ' by Interac e-Transfer (card payments are paused; we confirm when we see it)' : ''}. If it cannot be booked at once (taken a moment ago, or your licence is not on file), it comes to us as a request with no charge, and we reply with a pay link or an offer.`,
  terms: 'Terms of use', and: ' and ', privacy: 'Privacy policy',
  sending: 'Sending', bookInstantly: 'Book instantly', send: 'Send request',
  // REQ-1242 (the owner Dec 16): at the last step, an optional way to book on the spot
  // REQ-1242, REQ-1420: the final step comes right after sending, and it is optional
  instantTipTitle: 'Want to book right away?',
  instantTipBody: 'Send your request, then do the final step on the next page: finish your profile with your ID. When the car can be booked instantly, your request then turns into an offer to approve, sign and pay. You can skip it.',
  afterInstant: (cardsOff: boolean) => `Next you sign and pay${cardsOff ? ' by Interac e-Transfer' : ''}; the car is confirmed at the website price. If it cannot be booked at once, it goes to us as a request with no charge.`,
  summary: 'Your request', estimate: '(estimate)', fromADay: (m: string) => `From ${m} a day`, chooseToSee: 'Choose a car to see the estimate.',
  // "Who referred you?" (ReferrerPicker.tsx)
  reach: 'How should we reach you?', referrer: 'Who referred you?', referrerChosen: 'They will be credited for your booking.', referrerHint: 'Type their name and choose them, or type the code from their flyer or card.',
  // REQ-711: the call-us note on the pricing steps (StuckHelp.tsx)
  stuckTitle: 'Stuck on the price or a step?', stuckBody: 'Call us and we help you through the request. It takes a few minutes, and we can answer anything about the price.',
  stuckCall: (display: string) => `Call ${display}`, stuckClose: 'No thanks, I am fine',
  waitTitle: 'No connection', waitBody: 'Your request is kept. It goes by itself as soon as the connection is back.', tryNow: 'Try now',
  offline: 'We could not reach our server. Check your connection and press Send request again. Your answers are saved on this device.'
} as const;
