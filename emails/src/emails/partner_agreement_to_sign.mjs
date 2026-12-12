import { hero, p, small, button, facts } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_agreement_to_sign',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-989 (6433): a renter signs the partner\'s own rental agreement on a booking of the partner\'s car. The partner reads it and signs its side in the portal.',
  timing: 'Immediate',
  subject: '{{booking_number}}: sign your side of the agreement',
  preheader: 'The renter signed your rental agreement.',
  ref: 'Partner agreement',
  body: [
    hero('Partner portal', 'Sign your side', 'The renter signed your rental agreement.'),
    facts(['Booking', '{{booking_number}}'], ['Car', '{{vehicle_name}}'], ['Agreement', '{{agreement_title}}'], ['Pickup', '{{pickup_on}}']),
    button('Read and sign', '@owner_partner'),
    small('Open Agreements in the partner portal. You draw your signature, and the time and your device are recorded with it.'),
  ],
  sample: { booking_number: 'CC-10999', vehicle_name: '2024 Toyota Camry', agreement_title: 'Lakeshore Rentals rental agreement', pickup_on: 'Dec 20, 2026' },
};
