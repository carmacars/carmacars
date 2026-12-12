import { hero, small, figure, button, p } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_payout_bank_needed',
  audience: 'owner',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'REQ-793 (6060): an Admin approved the owner\'s payout in the weekly Admin call, but the owner has no verified Canadian bank account, so Airwallex cannot send it. Once a payout.',
  timing: 'Immediate, when the payout is approved',
  subject: 'Add your bank account to get your {{payout_amount}} payout',
  preheader: 'We pay owners by bank transfer. Add your account in your owner portal.',
  ref: 'Payout',
  body: [
    hero('Payout waiting', 'Your payout is ready to send', 'Hi {{first_name}}. Your {{payout_what}} payout is approved, but we do not have a bank account for you yet.'),
    figure('Waiting for you', '{{payout_amount}}', 'Sent by bank transfer once your account is confirmed.'),
    p('Add your Canadian bank account (institution, transit and account number) in your owner portal. We confirm new details with you by phone before the first transfer, then the payout goes out.'),
    button('Add my bank account', '{{bank_url}}'),
    small('We never ask for bank details by email or text. Only enter them in your owner portal.'),
  ],
  sample: { first_name: 'Sam', payout_amount: '$1,922.25', payout_what: 'owner statement', bank_url: 'https://carmacars.ca/owner/banking' },
};
