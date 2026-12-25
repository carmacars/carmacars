import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_application_received',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'An owner vehicle application is submitted (vehicle onboarding row created with status intake), for a first vehicle or an added vehicle.',
  timing: 'Immediate',
  subject: 'We have your application for the {{vehicle_name}}',
  preheader: 'We check the car and set its terms within 1 business day. Here is what happens next.',
  ref: 'Owner application',
  body: [
    hero('Application received', 'Thanks, {{first_name}}. We have your vehicle.', 'We are checking your {{vehicle_name}} now and will set its terms within 1 business day.'),
    facts(
      ['Vehicle', '{{vehicle_name}}'],
      ['VIN', '{{vehicle_vin}}'],
      ['Plate', '{{vehicle_plate}}'],
      ['Held as', '{{ownership_summary}}'],
    ),
    h('What happens next'),
    steps(
      ['You: sign your main agreement', 'As soon as your profile is complete it is ready in your owner portal. You can sign it while we check the car. It does not set this car\'s fees.'],
      ['Us: check the car and set its terms', 'Within 1 business day. A vehicle with a rebuilt, salvage or irreparable brand cannot be enrolled.'],
      ['You: confirm the car\'s terms', 'You see its exact fees and your share first. Nothing is owed before you sign for the car.'],
      ['Then: documents, registration, photos', 'We email you each time it is your turn, with one thing to do.'],
    ),
    button('View my application', '@owner_application'),
    small('You can add or correct details on the same page until we send your terms.'),
  ],
  sample: {
    vehicle_name: '2023 Toyota RAV4 XLE', vehicle_vin: '2T3P1RFV0PC000000', vehicle_plate: 'CXRV 310',
    ownership_summary: 'Individual, financed',
  },
};
