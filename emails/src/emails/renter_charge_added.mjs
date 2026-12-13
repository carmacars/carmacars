import { hero, small, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_charge_added',
  audience: 'renter',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'REQ-100: staff add a fee to a booking that is confirmed or on the road (Change or add a fee, or the connector\'s change_booking_fees), and the booking now has a balance to pay. After the return, renter_extra_charge tells the renter instead.',
  timing: 'Immediate, when the fee is saved',
  subject: 'A charge was added to booking {{booking_number}}: {{balance_due}} to pay',
  preheader: '{{charge_summary}}. Pay it from your booking.',
  ref: 'Booking {{booking_number}}',
  body: [
    hero('Booking charge', 'A charge was added to your booking', 'Hi {{first_name}}, our team added a charge to booking {{booking_number}}.'),
    facts(
      ['What was added', '{{charge_summary}}'],
      ['Now to pay', '{{balance_due}}'],
    ),
    button('Pay now', '@booking'),
    small('Your booking shows each price line and a Pay button. You can also pay our team by e-Transfer or cash. If you think this charge is wrong, reply to this email and tell us why.'),
  ],
  sample: { charge_summary: 'Other charge: Young driver fee, $70.00 plus HST', balance_due: '$79.10' },
};
