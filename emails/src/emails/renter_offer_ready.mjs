import { hero, p, button, small, vehicle, keyfacts, price, compare, when, notice, facts, h } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_offer_ready',
  audience: 'renter',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'A booking_offers row is created with status sent by app.send_offer(), which moves the booking from requested to offered. Fires for every offer version: is_revised is true when the version is greater than 1 or an earlier offer was superseded, so this email also serves as the revised offer (there is no separate renter_offer_revised). has_adjustments is true when the offer differs from what the renter asked for; adjustments lists each difference. has_note is true when staff typed a message (or an edit says what changed): offer_note shows it, whatever else changed (REQ-1347).',
  timing: 'Immediate',
  subject: 'Your offer is ready: {{vehicle_name}}, {{pickup_date}}',
  preheader: 'Approve, sign and pay by {{offer_expires_at}} to confirm. Total {{total_amount}}.',
  ref: 'Request {{booking_number}}',
  sample: {
    is_revised: false,
    has_adjustments: true,
    has_note: true,
    offer_url: 'https://carmacars.ca/account/bookings/CC-10482/offer',
    offer_note: 'The car comes back from another rental at 9:30, so we moved your pickup and return to 10:00. The price is unchanged.',
    adjustments: [
      { label: 'Pickup time', before: 'Fri, Oct 23, 9:00 am', after: 'Fri, Oct 23, 10:00 am' },
      { label: 'Return time', before: 'Mon, Oct 26, 9:00 am', after: 'Mon, Oct 26, 10:00 am' },
    ],
    offer_expires_at: 'Wed, Oct 21 at 2:15 pm',
  },
  body: [
    hero('Offer ready', 'Your car is available. Approve to confirm.', 'We reviewed your request, {{first_name}}. Nothing is booked or charged until you approve, sign and pay.'),
    when('is_revised', [
      notice('info', 'This replaces our earlier offer', 'The offer we sent before is closed. Only this one can be approved.'),
    ]),
    vehicle(),
    keyfacts(
      { label: 'Pickup', value: '{{pickup_date}}', sub: '{{pickup_time}}' },
      { label: 'Return', value: '{{return_date}}', sub: '{{return_time}}' },
    ),
    when('has_adjustments', [
      notice('alert', 'We changed part of your request', 'Check the new times below before you approve.'),
      compare('adjustments'),
    ]),
    when('has_note', [
      notice('info', 'A message from our team', '{{offer_note}}'),
    ]),
    price({ each: 'line_items', total: ['Total to pay now', '{{total_amount}}'] }),
    facts(
      ['Pickup place', '{{pickup_place}}'],
      ['Return place', '{{return_place}}'],
      ['Kilometres included', '{{km_allowance}}, then {{overage_rate}} per km'],
      ['Security deposit', '{{deposit_amount}} on a credit card, a hold on the day of pickup, separate from the total'],
      ['Paying by debit', 'A debit card is welcome. Choose debit when you pay: the deposit is higher with debit.'],
    ),
    // the offer page; for a renter who never confirmed the email (no password yet), a one-time link that signs them in
    button('Review, approve and pay', '{{offer_url}}'),
    when('licence_missing', [
      notice('alert', 'Upload your driver\'s licence', 'We need the front and back of your licence and a selfie holding it before you can accept the offer. It takes a minute: [upload your licence](@booking_verify).'),
    ]),
    notice('info', 'This offer is open until {{offer_expires_at}}', 'First to pay gets the car. The offer does not hold it: if another renter pays for the same car and dates first, we withdraw the offer and tell you.'),
    small('For different dates or another car, [ask for a change](@booking_change) before you approve. To pass on this offer, do nothing and it will expire.'),
  ],
};
