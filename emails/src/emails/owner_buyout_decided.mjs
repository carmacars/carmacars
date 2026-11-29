import { hero, p, small, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_buyout_decided',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-172 (migration 5322): an Admin accepts or declines an owner\'s buyout request (Admin > Owners > the owner, Leaving and buyouts), or the request lapses with no answer by the end of the notice (app.job_buyouts_lapse). Accepted needs the Canadian Black Book value on the request; the price is that value plus the Buyout Premium (10%).',
  timing: 'Immediate',
  subject: 'Your buyout request for your {{vehicle_name}}: {{decision_word}}',
  preheader: '{{decision_lead}}',
  ref: 'Buyout',
  body: [
    hero('Buyout request', 'Your buyout request: {{decision_word}}', 'Hi {{first_name}}. {{decision_lead}}'),
    facts(
      ['Canadian Black Book value', '{{value_text}}'],
      ['Price, value plus {{premium_pct}}', '{{price_text}}'],
      ['Notice ends', '{{decide_by}}'],
    ),
    p('{{decision_next}}'),
    button('Open my car', '{{portal_url}}'),
    small('Questions? Reply to this email.'),
  ],
  sample: { vehicle_name: '2021 Toyota Camry', decision_word: 'accepted', decision_lead: 'We accept your offer to sell us your 2021 Toyota Camry.',
    value_text: '$24,000.00', premium_pct: '10%', price_text: '$26,400.00, plus any sales tax', decide_by: 'Thu, Jan 28, 2027',
    decision_next: 'The sale closes by the end of the notice, as is, with clear title. Any lender or lease company is paid from the price first. We send you the papers to sign.',
    portal_url: 'https://carmacars.ca/owner/vehicles/00000000-0000-4000-8000-000000000001#leaving' },
};
