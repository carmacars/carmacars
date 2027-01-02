// The words of the fleet page (/cars) and its filters, once for the website (FleetBrowser, app/cars/page.tsx) and the
// app's Cars tab (REQ-844). No imports: the app reads this file as it is.
export const SEATS = [['any', 'Any'], ['2', '2'], ['5', '5+'], ['7', '7+']] as const;
export const SORTS = [['featured', 'Trending'], ['price-asc', 'Price, low to high'], ['price-desc', 'Price, high to low'], ['deposit', 'Deposit, lowest first'], ['seats', 'Seats, most first'], ['name', 'Name, A to Z']] as const;
export const TRANS = [['any', 'Any'], ['Automatic', 'Automatic'], ['Manual', 'Manual']] as const;
export const FLEET = {
  h1: (city: string) => `Cars to rent in ${city}`,
  lead: 'Add your dates to see which cars are available and what the whole trip costs. Pick up, or have it delivered.',
  when: 'Trip dates', addDates: 'Add your dates to see prices', done: 'Done',
  pickupTime: 'Pickup time', returnTime: 'Return time', sortBy: 'Sort by', filters: 'Filters',
  type: 'Type', anyOf: '(any of these)', instant: 'Instant booking', instantNote: '(pay and it is confirmed, with a complete profile)',
  young: 'Takes drivers 18 to 20', withDeposit: (m: string) => `a day, ${m} deposit`,
  seats: 'Seats', make: 'Make', anyMake: 'Any make', model: 'Model', anyModel: 'Any model', colour: 'Colour', transmission: 'Transmission',
  rate: 'Daily rate', anyPrice: 'Any price', upToADay: (m: string) => `Up to ${m} a day`, upTo: (m: string) => `Up to ${m}`,
  showBooked: 'Also show cars booked for my dates', clearAll: 'Clear all', show: (n: string) => `Show ${n}`, noneMatch: 'No cars match',
  heading: (hasDates: boolean, free: number, from: string, to: string, some: boolean) => hasDates ? `${free ? 'Cars available' : 'No cars available'} ${from} to ${to}` : some ? 'Cars that match' : 'Every car',
  anyDates: 'Any dates', active: (n: number) => `Filters · ${n} active`,
  seatChip: (v: string) => (v === '2' ? '2 seats' : `${v}+ seats`), removeFilter: 'Remove filter',
  noLive: 'Live availability is not loading', noLiveBody: 'You can still send a request and we will confirm.',
  someBooked: 'Some cars that match are booked for those dates.', showAnyway: 'Show them anyway',
  emptyBooked: 'Everything is booked for these dates.', emptyBookedBody: 'Try different dates or ask us.',
  empty: 'No cars match.', emptyBody: 'Nothing in the fleet fits every filter for those dates. Loosen a filter, or change the dates by a day or two.',
  clearFilters: 'Clear filters', clearDates: 'Clear dates', askUs: 'Ask us',
  makes: 'Browse by make', band: 'Tell us the trip. We’ll suggest the car.', bandLead: 'How many people, how far, how long. We suggest a car and send a price.',
  // the car card (components/CarCard.tsx)
  card: { repPhoto: 'Representative photo', soon: 'Photos coming soon', example: 'Example car', booked: 'Booked for your dates', hot: 'Hot', aDay: 'a day',
    days: (n: number, withHst?: string) => `${n} ${n === 1 ? 'day' : 'days'}, ${withHst ? `${withHst} with HST` : 'before HST'}`, code: (c: string, after = true) => `${after ? ' · ' : ''}Car code ${c}`, perk: (noCard: boolean) => `Insurance included${noCard ? ', no credit card needed' : ''}`,
    save: 'Save', saved: 'Saved', compare: 'Compare', inCompare: 'In compare', full: 'You can compare 4 cars. Take one out first.' },
  // Saved cars (/saved)
  savedH1: 'Saved cars', savedLead: 'Kept on this device. Nothing is sent to us.', recent: 'Recently viewed',
  savedEmpty: 'Tap Save on a car to keep it here. It stays on this device.', recentEmpty: 'Cars you open show up here.', seeFleet: 'See the fleet', clearSaved: 'Clear saved cars'
} as const;
