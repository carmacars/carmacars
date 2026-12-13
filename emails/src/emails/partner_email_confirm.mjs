import { hero, p, small, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_email_confirm',
  audience: 'partner',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-473 (7021): a referral partner typed a new contact email on their partner page. Sent to the new address; the change waits until the link is pressed (3 days).',
  timing: 'Immediate',
  subject: 'Confirm your new email for CarmaCars',
  preheader: 'Press the button to use this address for your partner page.',
  ref: 'Partner page',
  body: [
    hero('Partner page', 'Confirm your new email', 'Hi {{first_name}}. You asked us to use this address for {{partner_name}}.'),
    button('Confirm this email', '{{confirm_url}}'),
    p('Until you confirm, we keep writing to the address we had. The link works for 3 days.'),
    small('Did not ask for this? Ignore this email and nothing changes.'),
  ],
  sample: { first_name: 'Sam', partner_name: 'Example Collision Centre', confirm_url: 'https://carmacars.ca/api/partner-email-confirm?t=3f1c7a2e-5b0d-4c1e-9a77-2b6c1d0e8f41' },
};
