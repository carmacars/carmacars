import { hero, small, figure, button, p } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_payout_bank_needed',
  audience: 'staff_field',
  also: ['staff_va_cs', 'staff_va_finance', 'staff_va_fleet', 'staff_va_sales'],
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-793 (6060): an Admin approved a staff member\'s pay in the weekly Admin call, but they have no verified Canadian bank account, so Airwallex cannot send it. Once a payout.',
  timing: 'Immediate, when the payout is approved',
  subject: 'Add your bank account to get your {{payout_amount}} pay',
  preheader: 'We pay staff by bank transfer. Add your account in your staff profile.',
  ref: 'Pay',
  body: [
    hero('Pay waiting', 'Your pay is ready to send', 'Hi {{first_name}}. Your {{payout_what}} of {{payout_amount}} is approved, but we do not have a bank account for you yet.'),
    figure('Waiting for you', '{{payout_amount}}', 'Sent by bank transfer once your account is confirmed.'),
    p('Add your Canadian bank account (institution, transit and account number) in your staff profile. An Admin confirms new details with you by phone before the first transfer, then your pay goes out.'),
    button('Add my bank account', '{{bank_url}}'),
    small('We never ask for bank details by email or text. Only enter them in your staff profile.'),
  ],
  sample: { first_name: 'Sam', payout_amount: '$1,922.25', payout_what: 'staff pay', bank_url: 'https://carmacars.ca/staff/field/profile' },
};
