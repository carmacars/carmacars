import { hero, p, small, button, facts, when } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'partner_insurance_expiring',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-989 (6433): the daily check finds a verified partner insurance policy that ends within the warning days (Program settings) or has ended, with no renewal on file. Once per policy and end date; Admin gets a To do.',
  timing: 'Daily check',
  subject: 'Your insurance policy {{policy_number}} ends {{ends_on}}',
  preheader: 'Send the renewal in the partner portal.',
  ref: 'Partner insurance',
  body: [
    hero('Partner portal', 'Your insurance policy', 'For {{scope}}.'),
    when('expired', [p('Your policy has ended. Cars it covers cannot be rented until we have the renewal.')], [p('Your policy ends soon. Send us the renewal so your cars stay bookable.')]),
    facts(['Insurer', '{{insurer}}'], ['Policy', '{{policy_number}}'], ['Ends', '{{ends_on}}']),
    button('Send the renewal', '@owner_partner'),
    small('Open Rules and insurance in the partner portal, add the new policy and upload its certificate.'),
  ],
  sample: { insurer: 'Example Insurance Co', policy_number: 'EX-12345', ends_on: 'Dec 31, 2026', scope: 'all your cars', expired: '' },
};
