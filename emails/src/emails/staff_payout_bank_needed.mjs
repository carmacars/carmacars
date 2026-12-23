import { hero, small, button, p } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_payout_bank_needed',
  audience: 'staff_field',
  also: ['staff_va_cs', 'staff_va_finance', 'staff_va_fleet', 'staff_va_sales'],
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-793 (6060), REQ-1080 (6680): a staff member\'s pay is approved but they have no bank account on file, or one without its institution or transit number, so Airwallex cannot send it. Once a payout, or once a monthly run (7419).',
  timing: 'Immediate, when the pay is approved',
  subject: 'Add your bank account so your pay goes out by itself',
  preheader: 'We pay staff by bank transfer. Add your account in your staff profile.',
  ref: 'Pay',
  body: [
    hero('Pay details', 'Add your bank account', 'Hi {{first_name}}. Your pay is approved, but we cannot send it yet: your bank account is missing or incomplete.'),
    p('Enter your Canadian bank account in your staff profile with all three numbers: institution (3 digits), transit (5 digits) and account. From then on your pay goes to it by itself every month.'),
    button('Add my bank account', '{{bank_url}}'),
    small('We never ask for bank details by email or text. Only enter them in your staff profile.'),
  ],
  sample: { first_name: 'Sam', bank_url: 'https://carmacars.ca/staff/field/profile' },
};
