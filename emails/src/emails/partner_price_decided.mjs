import { hero, p, small, button, facts, when } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_price_decided',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-989 (6433): an Admin approves or denies a price a partner asked for one of its cars (Admin > Partners). The portal alert goes out at the same moment.',
  timing: 'Immediate',
  subject: 'Your price for the {{vehicle_name}}',
  preheader: 'Your price request was decided.',
  ref: 'Partner price',
  body: [
    hero('Partner portal', 'Your price request', 'For the {{vehicle_name}}.'),
    when('approved',
      [p('Your price is approved. These are now your rates a day for this car:'),
       facts(['1 to 2 days', '{{base_rate}}'], ['3 days or more', '{{multi_day_rate}}'], ['7 days or more', '{{long_term_rate}}'])],
      [p('Your price was not approved.')]),
    when('decision_note', [p('{{decision_note}}')]),
    button('Open the partner portal', '@owner_partner'),
    small('You can ask a new price for a car at any time in the portal.'),
  ],
  sample: { vehicle_name: '2024 Toyota Camry', approved: 'yes', base_rate: '$89.00', multi_day_rate: '$79.00', long_term_rate: '$69.00', decision_note: '' },
};
