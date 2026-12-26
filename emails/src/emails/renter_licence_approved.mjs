import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';
import { trip, places, bookingPrice } from '../snippets.mjs';

export default {
  code: 'renter_licence_approved',
  audience: 'renter',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'The website approves every driver\'s licence on an offer or a booking (once per booking).',
  timing: 'Immediate',
  subject: 'Your licence is approved',
  preheader: 'We check it is you when we hand over the car.',
  ref: 'Booking {{booking_number}}',
  body: [
    hero('Approved', 'Your licence is approved', '{{first_name}}, your licence passed. We check it is you when we hand over the car.'),
    trip(),
    list('Bring your **original driver\'s licence** when you pick up a booked car.'),
    button('View my booking', '@booking'),
  ],
};
