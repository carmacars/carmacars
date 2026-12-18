import { hero, small, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'insurer_car_registration',
  audience: 'insurer',
  category: 'transactional',
  // REQ-1186: sent as Blind Spot Car Rental (insurer mail never names the rental company), replies to its mailbox
  from: FROM.blindspot,
  digest: false,
  trigger: 'REQ-1186 (7250): a car\'s registration (ownership permit) is filed on a car of the fleet: it goes to the fleet insurer\'s email for new cars (the fleet policy), with a 7-day link to the file.',
  timing: 'Immediate, when the registration is filed on the car',
  subject: 'Vehicle registration for policy {{policy_number}}: {{vehicle_name}}',
  preheader: 'Plate {{plate_text}}, VIN {{vin}}. Please add it to the policy.',
  ref: 'Policy {{policy_number}}',
  body: [
    hero('Vehicle registration', 'Please add this vehicle to the policy', 'Hello. Here is the registration of a vehicle for policy {{policy_number}}, named insured {{named_insured}}.'),
    facts(
      ['Vehicle', '{{vehicle_name}}'],
      ['Plate', '{{plate_text}}'],
      ['VIN', '{{vin}}'],
      ['Policy', '{{policy_number}}'],
    ),
    button('Open the registration', '{{supporting_document_url}}'),
    small('The link works for {{link_expiry}}. Reply to this email to confirm, or if you need anything else for this vehicle.'),
  ],
  sample: { policy_number: 'FL-55120', named_insured: '18122211 Canada Inc.', vehicle_name: '2022 Toyota Corolla LE', plate_text: 'CCAB 123', vin: '2T1BURHE0JC000000', supporting_document_url: 'https://carmacars.ca/d/sample-registration-link', link_expiry: '7 days' },
};
