import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';
import { trip, places, bookingPrice } from '../snippets.mjs';

export default {
  code: 'renter_request_received',
  audience: 'renter',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'A booking row is created with status requested (booking event requested; the renter submitted the request form).',
  timing: 'Immediate',
  subject: 'We have your request for the {{vehicle_name}}',
  preheader: 'This is a request, not a booking. Complete your profile to turn it into an instant booking.',
  ref: 'Request {{booking_number}}',
  body: [
    hero('Request received', 'We have your request, {{first_name}}', 'This is a request, not a booking: no card has been taken. A person on our team is checking the car and your dates now.'),
    vehicle(),
    trip(),
    facts(
      ['Pickup place', '{{pickup_place}}'],
      ['Return place', '{{return_place}}'],
      { label: 'Estimate', value: '{{estimate_amount}} with HST. This is an estimate.', when: 'estimate_amount' },
    ),
    h('What happens next'),
    // REQ-1171: an insurance replacement has no price for the renter: the insurer sets the rate with us
    when('insurance_replacement', [
      steps(
        ['We call your insurer', 'We confirm your claim and the rental your insurer approves. Your insurer sets the rate, so we show you no price.'],
        ['We confirm the car with you', 'Once your insurer approves it, we send you the rental agreement to sign.'],
      ),
    ], [
      steps(
        ['We review your request', 'We check the car, the dates and the price. We may suggest a small change, such as a different pickup time.'],
        ['A salesperson sends you an offer', 'It shows your final price, which may be higher or lower than the estimate, and anything we changed.'],
        ['You accept the offer, sign and pay', 'Only then is the car booked. Until then it is not held, and another renter can book it first. A security deposit hold is taken later, on the day of pickup.'],
      ),
    ]),
    button('View my request', '@booking_request'),
    notice('info', 'Turn your request into an instant booking', 'Complete your profile and verify your ID: [complete your profile](@booking_verify). The moment it is complete, your request becomes an instant booking by itself if the car can be booked instantly, is still free and has the same price: we send you the offer to approve, sign and pay. Your profile page shows exactly what is missing.'),
    when('licence_missing', [
      notice('alert', 'Upload your driver\'s licence', 'We need the front and back of your licence and a selfie holding it before you can accept the offer. It takes a minute: [upload your licence](@booking_verify).'),
    ]),
    when('licence_missing', [], [small('Your licence is on file. Nothing more is needed from you until our offer arrives.')]),
  ],
  sample: { estimate_amount: '$468.95', insurance_replacement: false },
};
