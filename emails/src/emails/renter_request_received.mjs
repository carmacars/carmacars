import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';
import { trip, places, bookingPrice } from '../snippets.mjs';

export default {
  code: 'renter_request_received',
  audience: 'renter',
  category: 'transactional',
  allowButtons: true, // one of two buttons: the final step, or the request
  from: FROM.bookings,
  digest: false,
  trigger: 'A booking row is created with status requested (booking event requested; the renter submitted the request form).',
  timing: 'Immediate',
  subject: 'We have your request for the {{vehicle_name}}',
  preheader: 'This is a request, not a booking. {{next_step}}',
  ref: 'Request {{booking_number}}',
  body: [
    hero('Request received', 'We have your request, {{first_name}}', 'This is a request, not a booking: no card has been taken. A person on our team is checking the car and your dates now.'),
    vehicle(),
    trip(),
    facts(
      ['Pickup place', '{{pickup_place}}'],
      ['Return place', '{{return_place}}'],
      // REQ-1515: booked by type (7920)
      { label: 'You booked by type', value: '{{car_type}}. We picked this car. If it has to change, you get a similar one at the same price.', when: 'car_type' },
      { label: 'Estimate', value: '{{estimate_amount}} with HST. This is an estimate.', when: 'estimate_amount' },
    ),
    // REQ-1420: the final step first, only when the database says this request can become an offer by itself (7790)
    when('book_now', [
      h('Final step: book right away'),
      p('{{next_step}} Approve it, sign and pay, and the car is booked. The car must still be free at the same price.'),
      button('Book right away', '@booking_verify'),
      small('You can skip this step: a person on our team then replies with an offer. [View my request](@booking_request).'),
    ]),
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
    when('book_now', [], [
      button('View my request', '@booking_request'),
      when('licence_missing', [
        notice('info', 'Send your driver\'s licence now', 'You need the front and back of your licence and a selfie holding it before you can accept the offer. It takes a minute: [upload your licence](@booking_verify).'),
      ], [small('Your licence is on file. Nothing more is needed from you until our offer arrives.')]),
    ]),
  ],
  sample: { estimate_amount: '$468.95', car_type: 'Economy sedan', insurance_replacement: false, book_now: true, next_step: 'Final step to book right away: finish your profile and your request turns into an offer by itself.' },
};
