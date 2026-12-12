import { hero, small, button, p } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_payout_waiting_invoices',
  audience: 'owner',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'REQ-1061 (6626, with REQ-1056): the owner chose to pay their invoices first, their payout is ready, and invoices billed by the payout date are still open, so the payout waits. Once a payout, from app.job_statements_finalize.',
  timing: 'Immediate, when the payout is ready and invoices are still open',
  subject: 'Your payout waits for your open invoices',
  preheader: 'You chose to pay your invoices first. Pay them and your payout goes out.',
  ref: 'Payout',
  body: [
    hero('Payout waiting', 'Your payout is ready', 'Hi {{first_name}}. You chose to pay your invoices first, so your payout waits for invoice {{invoice_numbers}}.'),
    p('Pay them in your owner portal, one by one or combined. Your full payout is sent automatically at the next run after they are paid. You can also switch to taking them off your payout instead.'),
    button('Pay my invoices', '{{invoices_url}}'),
    small('Log in to your owner portal to see your statement and amounts.'),
  ],
  sample: { first_name: 'Sam', invoice_numbers: 'INV-1122, INV-1121', invoices_url: 'https://carmacars.ca/owner/invoices' },
};
