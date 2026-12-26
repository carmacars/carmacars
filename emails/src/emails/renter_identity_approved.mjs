import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';
import { trip, places, bookingPrice } from '../snippets.mjs';

export default {
  code: 'renter_identity_approved',
  audience: 'renter',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'The website approves every driver\'s licence, or every driver is verified and the coverage proof is confirmed (once per booking).',
  timing: 'Immediate',
  subject: 'Your licence is approved for {{pickup_date}}',
  preheader: 'Bring your original licence.',
  ref: 'Booking {{booking_number}}',
  body: [
    hero('Approved', 'Your licence is approved', '{{first_name}}, your licence passed. We check it is you when we hand over the car.'),
    trip(),
    h('Bring these when you pick the car up'),
    list(
      'Your **original driver\'s licence**. A photo or a copy is not accepted.',
      'The **physical card you pay with**, in your name.',
    ),
    button('View my booking', '@booking'),
  ],
};
