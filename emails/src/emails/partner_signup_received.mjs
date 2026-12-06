import { hero, p, small, steps, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_signup_received',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-825 (6190): a rental company sends the partner application on /partners/rental-companies/apply. Sent once per application (the same company and email within 30 days is one application). No staff email address or phone number is in it (REQ-613).',
  timing: 'Immediate',
  subject: 'We got your partner application, {{company_name}}',
  preheader: 'A person reads every application and replies by email.',
  ref: 'Partner sign-up',
  body: [
    hero('Partner application', 'Thank you, {{first_name}}', 'We have your application for {{company_name}} in {{place_label}}.'),
    p('A person reads every application and replies by email. Sending it commits you to nothing and costs nothing.'),
    steps(
      ['We read it', 'We look at where your cars are, how many you have and how you manage them.'],
      ['We reply', 'We tell you if it fits, where your cars could be listed first, and the commission before you sign.'],
      ['You sign and send your cars', 'The partner agreement is signed online. Your cars come in by a feed, a CRM link or a sheet.'],
    ),
    button('Visit CarmaCars', '@home'),
    small('We do not promise a number of leads or rentals: earnings depend on the bookings your cars get. If you did not apply, you can ignore this email.'),
  ],
  sample: { first_name: 'Dana', company_name: 'Lakeshore Rentals', place_label: 'Austin, TX' },
};
