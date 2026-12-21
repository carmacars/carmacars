import { hero, small, facts, button, notice } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_etransfer_request',
  audience: 'renter',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'R50 hotfix 2 (5350, REQ-127): a renter pays by e-Transfer (card payments are paused, or they pressed Pay by e-Transfer instead on Sign and pay). The exact amount, the company e-Transfer email and the booking number as the message. Once per amount: new amounts replace the request and send it again.',
  timing: 'Immediate',
  subject: 'Send {{etransfer_amount}} by e-Transfer for booking {{booking_number}}',
  preheader: 'To {{e_transfer_email}}, with {{etransfer_message}} as the message.',
  ref: 'Booking {{booking_number}}',
  body: [
    hero('e-Transfer request', 'Send {{etransfer_amount}}', 'Hi {{first_name}}. To pay for booking {{booking_number}}, send one Interac e-Transfer from your bank\'s app with these details.'),
    facts(
      ['Amount', '{{etransfer_amount}}'],
      ['Send to', '{{e_transfer_email}}'],
      ['Message', '{{etransfer_message}}'],
      ['Rental and fees', '{{etransfer_rental}}'],
      ['Deposit', '{{etransfer_deposit}}'],
    ),
    notice('info', 'Write the booking number as the message', 'We match your e-Transfer to your booking by its number. We hold your booking while it arrives and email you when it is recorded.'),
    button('Open your booking', '@booking'),
    small('A deposit sent by e-Transfer comes back the same way after the trip, less anything owed.'),
  ],
  sample: { etransfer_amount: '$1,240.50', e_transfer_email: 'pay@example.test', etransfer_message: 'CC-10482', etransfer_rental: '$740.50', etransfer_deposit: '$500.00' },
};
