import { hero, p, small, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_signup_declined',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-824 (6180): an Admin declines a partner application in Admin > Partners > Sign-ups. No staff email address or phone number is in it (REQ-613).',
  timing: 'Immediate',
  subject: 'About your partner application, {{company_name}}',
  preheader: 'We cannot take it on right now, and you can apply again.',
  ref: 'Partner sign-up',
  body: [
    hero('Partner application', 'Thank you for applying, {{first_name}}', 'We read the application from {{company_name}} with care.'),
    p('We are not able to take it on at this time. We list partner cars where renters can rent them, and your cars are outside that today.'),
    p('You are welcome to apply again later, for example when your fleet or your location changes.'),
    button('Visit CarmaCars', '@home'),
    small('Thank you for thinking of CarmaCars.'),
  ],
  sample: { first_name: 'Dana', company_name: 'Lakeshore Rentals' },
};
