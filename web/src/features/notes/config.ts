// REQ-824: the quiet blog at /notes (kit @almash/kit/blog). The brand's part: who writes, what about, what facts, and which
// other businesses a post may link. The rules (voice, links, cadence) live in the kit.
import type { BlogConfig } from './blog/index.ts';

export const NOTES_PATH = '/notes';

export const NOTES: BlogConfig = {
  brandSlug: 'carmacars', brandName: 'CarmaCars', origin: 'https://carmacars.ca', basePath: NOTES_PATH, cadenceDays: 3, maxLinks: 2,
  personas: [
    { id: 'desk', byline: 'The CarmaCars desk', voice: 'Calm and practical, like a shop owner explaining the job to a new customer. Short sentences, a dry remark now and then, no hype.' },
    { id: 'road', byline: 'CarmaCars, on the road', voice: 'Chatty and concrete. Starts from a small everyday situation (a school run, a wedding weekend, a cold morning) and works back to how the rental handles it.' }
  ],
  targets: [
    { key: 'ajar', name: 'Ajar', url: 'https://ajar.rent/', topics: ['gear', 'travel', 'moving'], anchors: ['renting gear from neighbours', 'a rental marketplace for everyday things', 'ajar.rent'] },
    { key: 'boook', name: 'Boook', url: 'https://boook.ca/', topics: ['stays', 'travel'], anchors: ['a short-term stay', 'Ontario property rentals', 'boook.ca'] },
    { key: 'adrunners', name: 'AdRunners', url: 'https://adrunners.ca/', topics: ['promotion'], anchors: ['flyer and door-hanger campaigns', 'adrunners.ca'] },
    { key: 'buyback', name: 'BuyBack Program', url: 'https://buybackprogram.ca/', topics: ['phones'], anchors: ['selling an old phone', 'buybackprogram.ca'] }
  ],
  topics: [
    { id: 'request-to-keys', title: 'From request to keys: what happens in between', brief: 'What a renter sees from sending a request to driving away.', tags: ['booking'],
      facts: ['A rental starts as a request, and asking costs nothing.', 'We reply with a price. The price is an offer and it does not hold the car.', 'The renter signs the rental agreement online.', 'Before pickup we need a photo of each driver\'s licence, front and back, and a selfie of each driver holding it.', 'The car is handed only to the renter, in person, with the original licence checked.'] },
    { id: 'condition-report', title: 'Why we photograph the car twice', brief: 'The condition report at pickup and at return, and what it settles.', tags: ['handover'],
      facts: ['A condition report and a set of photos are made at pickup, with the renter, and both sign it.', 'At return we check kilometres, fuel or charge, cleanliness, keys and any new damage, with the renter there.', 'The return is compared with the pickup photos.', 'Damage that could not be seen at return is reported to the renter afterwards.'] },
    { id: 'weekend-away', title: 'Packing a rental for a weekend away', brief: 'Planning space and extras for a short trip, including what is easier to borrow than buy.', tags: ['travel', 'gear', 'stays'],
      facts: ['A trip can be extended from the booking, from 1 hour to 1 month, when the car is available.', 'The car can be delivered to an address or an airport, or picked up at our location.', 'Ajar is a marketplace where people rent things from each other.', 'Boook rents properties for short stays in Ontario.'] },
    { id: 'licence-photos', title: 'Why we ask for a licence photo and a selfie', brief: 'The checks before pickup and why they happen early.', tags: ['verification'],
      facts: ['We need a photo of each driver\'s licence, front and back.', 'We need a selfie of each driver holding their licence.', 'The checks are done early so pickup is a handover and not a form.', 'At pickup we still check the original licence.'] }
  ]
};
