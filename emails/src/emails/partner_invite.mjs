import { hero, p, small, button, steps } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_invite',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-989 (6433): an Admin makes a partner invite link in Admin > Partners and gives an email address. The link works once and expires. No staff email address or phone number is in it (REQ-613).',
  timing: 'Immediate',
  subject: 'Your CarmaCars partner portal invite',
  preheader: 'Register {{company_name}} in about a minute.',
  ref: 'Partner invite',
  body: [
    hero('Partner portal', 'Register {{company_name}}', 'CarmaCars invited you to the partner portal.'),
    p('In the portal you add your cars, set your prices, block the days a car is not free, see your bookings and statements, and sign your side of each rental agreement.'),
    steps(
      ['Open the link', 'Enter your name, email and phone. It takes about a minute.'],
      ['Set your password', 'We email you a link to choose your password.'],
      ['Add your cars', 'Plate or VIN, year, make, model, photos and your price a day. We fill in the rest.'],
    ),
    button('Register now', '{{invite_url}}'),
    small('This link works once and expires on {{expires_on}}. If it has expired, ask us for a new one.'),
  ],
  sample: { company_name: 'Lakeshore Rentals', invite_url: 'https://carmacars.ca/partner-invite/sample', expires_on: 'Dec 18, 2026' },
};
