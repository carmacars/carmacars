import { hero, small, figure, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_payout_sent',
  audience: 'partner',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'REQ-793 (6060): Airwallex reports a referral partner\'s commission payout paid (approved in the weekly Admin call, sent to the partner\'s verified bank account). Sent by the payouts job (it signs the partner\'s page link).',
  timing: 'Within 5 minutes of Airwallex reporting it paid',
  subject: 'Commission sent: {{payout_amount}}',
  preheader: 'By bank transfer to your account ending {{bank_last4}}.',
  ref: 'Commission payout',
  body: [
    hero('Commission sent', 'Your commission is on its way', 'Hi {{first_name}}. We sent the commission for {{partner_name}} by bank transfer.'),
    figure('Paid', '{{payout_amount}}', 'To your account ending {{bank_last4}}.'),
    facts(
      ['Rentals and adjustments', '{{rentals_count}}'],
      ['Sent on', '{{payment_date}}'],
      ['Transfer reference', '{{payout_reference}}'],
    ),
    button('See my referrals', '{{portal_url}}'),
    small('Bank transfers usually show within a few business days. If your account is no longer right, update it on your partner page before the next payout.'),
  ],
  sample: { first_name: 'Sam', partner_name: 'Example Collision Centre', payout_amount: '$660.00', bank_last4: '6621', rentals_count: '3', payment_date: 'Mon, Dec 7, 2026', payout_reference: 'Airwallex 7f3c9b2e', portal_url: 'https://carmacars.ca/partners/portal/sample/sample' },
};
