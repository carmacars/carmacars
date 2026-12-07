import { hero, p, small, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_buyout_requested',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-172 (migration 5322): the owner asks CarmaCars to buy one of their cars, in the owner portal on the car page (Leaving). The request starts the notice (2 months on the new agreement, 30 days until the owner accepts it); an Admin gets the To do "Buyout request" and the email staff_buyout_requested at the same moment.',
  timing: 'Immediate',
  subject: 'We have your buyout request for your {{vehicle_name}}',
  preheader: 'Our answer comes by {{decide_by}}, the end of the notice.',
  ref: 'Buyout',
  body: [
    hero('Buyout request', 'We have your request to sell us your {{vehicle_name}}', 'Hi {{first_name}}, this confirms your written request in your owner portal. Your car stays in the program and keeps earning in the meantime.'),
    facts(
      ['Request received', '{{requested_on}}'],
      ['Notice ends', '{{decide_by}}'],
      ['Price', '{{value_note}}'],
    ),
    p('A buyout needs the notice in your agreement. A buyout is our choice: we tell you in writing whether we accept, and the price, by the end of the notice. Any lender or lease company is paid from the price first.'),
    button('Open my car', '{{portal_url}}'),
    small('Questions? Reply to this email.'),
  ],
  sample: { vehicle_name: '2021 Toyota Camry', requested_on: 'Sat, Nov 28, 2026', decide_by: 'Thu, Jan 28, 2027',
    value_note: 'Canadian Black Book value plus 10%, plus any sales tax. We look up the value and tell you the price.',
    portal_url: 'https://carmacars.ca/owner/vehicles/00000000-0000-4000-8000-000000000001#leaving' },
};
