import { hero, small, rows } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_details_needed',
  audience: 'staff_field',
  also: ['staff_va_cs', 'staff_va_finance', 'staff_va_fleet', 'staff_va_sales'],
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-1383 (7685): something only the staff member can give is still missing on their own record (bank account, legal name, SIN, void cheque, birthday, home address, phone, licence number, signed agreement). One email with every missing item, each a link to the page where they enter it. It stops when nothing is missing or their access ends.',
  timing: 'About 10 to 11 am Toronto: every 3 days for the first four, then every 7 days',
  subject: 'We still need a few details from you',
  preheader: 'Each one takes a minute, in your staff portal.',
  ref: 'Your details',
  body: [
    hero('Your details', 'Please add what is missing', 'Hi {{first_name}}. Your staff record is missing the details below. Tap one to open the page where you add it.'),
    rows('items', '{{title}}', '{{note}}', '{{url}}'),
    small('Only enter these in your staff portal. Never send a SIN or bank number by email or text. This email repeats until everything is in.'),
  ],
  sample: {
    first_name: 'Sam',
    items: [
      { title: 'Bank account', note: 'Your institution, transit and account numbers. Your pay goes to it by itself.', url: 'https://carmacars.ca/staff/field/pay#pay' },
      { title: 'Pay details for payroll', note: 'Still missing: full legal name, SIN, void cheque.', url: 'https://carmacars.ca/staff/field/pay#pay-details' },
      { title: 'Birthday', note: 'The month and day only.', url: 'https://carmacars.ca/staff/field/profile#bd-t' },
    ],
  },
};
