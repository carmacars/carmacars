import { hero, small, button, p } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_payout_choice_needed',
  audience: 'owner',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'REQ-1061 (6626): the owner has open invoices and has not picked how to settle them (take them off the payout, or pay them first), so their statement and payout wait. Once a statement, from app.job_statements_finalize.',
  timing: 'Immediate, when a payout date comes and no option is picked',
  subject: 'Pick how to settle your invoices to get your payout',
  preheader: 'Your payout is sent once you pick an option in your owner portal.',
  ref: 'Payout',
  body: [
    hero('Payout waiting', 'One step before your payout', 'Hi {{first_name}}. You have open invoices, and your payout waits until you pick how to settle them.'),
    p('In your owner portal, under Money, Invoices, pick one: take them off your payout, or pay them first and then get your full payout. Your payout is sent automatically once you pick.'),
    button('Pick an option', '{{invoices_url}}'),
    small('Log in to your owner portal to see your statement and amounts.'),
  ],
  sample: { first_name: 'Sam', invoices_url: 'https://carmacars.ca/owner/invoices' },
};
