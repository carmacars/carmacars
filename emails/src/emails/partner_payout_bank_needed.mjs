import { hero, small, figure, button, p } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_payout_bank_needed',
  audience: 'partner',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'REQ-793 (6060): an Admin approved a referral partner\'s commission payout in the weekly Admin call, but the partner has no verified Canadian bank account, so Airwallex cannot send it. Sent by the payouts job (it signs the partner\'s page link). Once a payout.',
  timing: 'Within 5 minutes of the approval',
  subject: 'Add your bank account to get your {{payout_amount}} commission',
  preheader: 'We pay commissions by bank transfer. Add your account on your partner page.',
  ref: 'Commission payout',
  body: [
    hero('Commission waiting', 'Your commission is ready to send', 'Hi {{first_name}}. The commission for {{partner_name}} is approved, but we do not have a bank account for you yet.'),
    figure('Waiting for you', '{{payout_amount}}', 'Sent by bank transfer once your account is confirmed.'),
    p('Add your Canadian bank account (institution, transit and account number) on your partner page. We confirm new details with you by phone before the first transfer, then the commission goes out.'),
    button('Add my bank account', '{{portal_url}}'),
    small('We never ask for bank details by email or text. Only enter them on your partner page.'),
  ],
  sample: { first_name: 'Sam', partner_name: 'Example Collision Centre', payout_amount: '$660.00', portal_url: 'https://carmacars.ca/partners/portal/sample/sample' },
};
