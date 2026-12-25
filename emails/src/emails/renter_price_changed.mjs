import { hero, small, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_price_changed',
  audience: 'renter',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'REQ-1335: staff remove or change a charge, or the short-notice upcharge, on a booking that is confirmed, on the road or returned, and nothing new is owed because of it. A change that leaves more to pay sends renter_charge_added instead; an offer that is out sends its new version.',
  timing: 'Immediate, when the change is saved',
  subject: 'The price of booking {{booking_number}} changed',
  preheader: 'New total {{new_total}}. {{money_text}}',
  ref: 'Booking {{booking_number}}',
  body: [
    hero('Booking price', 'The price of your booking changed', 'Hi {{first_name}}, our team changed the price of booking {{booking_number}}.'),
    facts(
      ['What changed', '{{change_summary}}'],
      ['Total with HST', '{{new_total}} (it was {{old_total}})'],
      ['Payment', '{{money_text}}'],
    ),
    button('View your booking', '@booking'),
    small('Your booking shows each price line. If something looks wrong, reply to this email.'),
  ],
  sample: { change_summary: 'Young driver fee: $70.00 to $0.00', old_total: '$548.05', new_total: '$468.95',
    money_text: 'You have paid $79.10 more than the new total. Our team checks it and sends it back the way you paid.' },
};
