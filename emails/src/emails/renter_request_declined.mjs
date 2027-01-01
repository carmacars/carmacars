import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';
import { trip, places, bookingPrice } from '../snippets.mjs';

export default {
  code: 'renter_request_declined',
  audience: 'renter',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'Booking status changes from requested to declined. Staff choose a reason; it fills decline_reason. When the reason says the renter asked to cancel, the email says their request is cancelled as they asked (7973).',
  timing: 'Immediate',
  subject: '{{closed_title}} for {{pickup_date}}',
  preheader: 'Nothing was charged. Here is what you can do next.',
  ref: 'Request {{booking_number}}',
  body: [
    hero('Request closed', '{{closed_title}}', '{{closed_line}}'),
    when('has_decline_reason', [notice('info', 'Reason', '{{decline_reason}}')]),
    trip(),
    p('Other cars may be free for the same dates. Take a look, or reply to this email and tell us what you need. We will check for you.'),
    button('See available cars', '@cars'),
  ],
  sample: { closed_title: 'We cannot fill your request', closed_line: 'Sorry, Alex. We are not able to offer the 2022 Toyota RAV4 for your dates. Nothing was booked or charged.', has_decline_reason: true, decline_reason: 'The car is already booked for part of those dates.' },
};
