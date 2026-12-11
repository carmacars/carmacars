import { hero, p, small, button, steps } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_signup_approved',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-825 (6190): an Admin approves a partner application in Admin > Partners > Sign-ups. The partner record is made at the same moment. No staff email address or phone number is in it (REQ-613).',
  timing: 'Immediate',
  subject: '{{company_name}} is approved as a CarmaCars partner',
  preheader: 'Next: sign the partner agreement and send your cars.',
  ref: 'Partner sign-up',
  body: [
    hero('Partner approved', 'Welcome, {{first_name}}', '{{company_name}} is now a CarmaCars partner.'),
    p('Here is what happens next.'),
    steps(
      ['Sign the partner agreement', 'It is short and in plain language, and you sign it online. It sets the commission, the monthly statement and the notice either side gives.'],
      ['Send your cars', 'Share a feed address, link your CRM, or send a sheet of your cars with their rates. Keep your calendar current so a car is never double booked.'],
      ['Your cars go live', 'We add them, renters book through CarmaCars, and you see your cars, bookings and statements in your account.'],
    ),
    button('Open my account', '@owner'),
    small('There is no listing fee. CarmaCars keeps a commission of each rental it books, and we do not promise a number of leads or rentals.'),
  ],
  sample: { first_name: 'Dana', company_name: 'Lakeshore Rentals' },
};
