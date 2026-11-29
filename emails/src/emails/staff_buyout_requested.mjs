import { hero, small, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_buyout_requested',
  audience: 'staff_admin',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-172 (migration 5322): an owner asks CarmaCars to buy one of their cars (owner portal, the car page, Leaving). Sent to the Admins at once, with the To do "Buyout request" due at the end of the notice.',
  timing: 'Immediate',
  subject: 'Buyout request: {{owner_name}}, {{vehicle_name}}, decide by {{decide_by}}',
  preheader: 'Enter the Canadian Black Book value, then accept or decline.',
  ref: 'Buyout',
  body: [
    hero('Buyout request', '{{owner_name}} offers to sell us the {{vehicle_name}}', 'The notice runs to {{decide_by}}. A buyout is our choice.'),
    facts(
      ['Request received', '{{requested_on}}'],
      ['Decide by', '{{decide_by}}'],
      ['Price', '{{value_note}}'],
      ['Owner note', '{{note}}'],
    ),
    button('Open the owner', '{{admin_url}}'),
    small('The price is the Canadian Black Book value plus 10%, plus any sales tax. Enter the value on the owner page; the price follows.'),
  ],
  sample: { owner_name: 'Jordan Lee', vehicle_name: '2021 Toyota Camry', requested_on: 'Sat, Nov 28, 2026', decide_by: 'Thu, Jan 28, 2027',
    value_note: 'No Canadian Black Book value on file yet', note: 'Moving abroad',
    admin_url: 'https://carmacars.ca/admin/owners/00000000-0000-4000-8000-000000000002#leaving' },
};
