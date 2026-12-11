// The words of the car page's Dates and price box (CarBooking), its sticky bar and the Book instantly / Request to book
// choice (BookChoice), once for the website and the app (REQ-844). No imports: the app reads this file as it is.
/** The Dates and price box (CarBooking) and its sticky bar. */
export const BOOKING = {
  title: 'Dates and price',
  anyCar: 'Any car, any time',
  anyCarBody: (h: number) => `Your tier lets you request this car on any dates, even ones it shows as taken. We will open it up for you and answer within ${h} ${h === 1 ? 'hour' : 'hours'}.`,
  anyCarTaken: ' These dates are taken now: your request goes to our Fleet team first.',
  taken: 'Those dates are taken',
  clash: (from: string, to: string) => `This car is booked for part of ${from} to ${to}. Pick other dates below, or look at similar cars.`,
  noLive: 'Live availability is not loading', noLiveBody: 'You can still send a request and we will confirm.',
  crossed: 'Days already booked are crossed out.', seeFull: 'See full availability',
  pickupTime: 'Pickup time', returnTime: 'Return time',
  deliver: 'Deliver it to me', collect: 'Pick it up from me at the end', plusDistance: (fee: string) => `+${fee} plus distance`,
  age: 'Driver’s age at pickup', ageOlder: (a: string) => `${a} or older`,
  addons: 'Add-ons', optional: 'optional', chosen: (n: number) => ` (${n} chosen)`,
  notice: (notice: string) => `Pickup and return any time, day or night, with at least ${notice}’ notice. You choose the place in your request.`,
  estimate: 'Your estimate', request: 'Request to book', instant: 'Book instantly',
  instantAssure: (cardsOn: boolean) => ['You pay now.', ` You fill in your details, then sign and pay${cardsOn ? '' : ' by Interac e-Transfer'}; the car is confirmed at this price. If it was taken a moment ago, it goes to us as a request with no charge.`] as const,
  requestAssure: (offerHours: string) => ['No payment now.', ` A salesperson sends the final price as an offer, open for ${offerHours} hours. The car is booked only when you accept it, sign and pay. If someone else pays for it first, we offer another car or other dates.`] as const,
  barFrom: (daily: string) => `From ${daily}`, barPick: 'a day. Pick dates for a total', changeDates: 'Change dates'
} as const;

/** The Book instantly / Request to book choice (BookChoice). */
export const CHOICE = {
  legend: 'How do you want to book?', request: 'Request to book', requestBody: 'No charge now. We check the car and send you a pay link or an offer to approve.',
  instant: 'Book instantly', rewards: 'Rewards', cardsOn: 'Pay now and the car is yours: confirmed at the website price.',
  cardsOff: 'Pay now by Interac e-Transfer (card payments are paused): confirmed once we see it.'
} as const;
