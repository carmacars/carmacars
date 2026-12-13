import { hero, rows, button, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'marketing_new_vehicles',
  audience: 'renter',
  category: 'marketing',
  from: FROM.hello,
  digest: false,
  // REQ-613: no email address or phone number in the email; replies go to the marketing reply-to (contact@)
  noContact: true,
  help: '**Questions?** Reply to this email. We reply {{reply_time}}.',
  trigger: 'New cars campaign (5822, REQ-262, app.job_marketing): the cars whose listing went live since the last email (published, bookable, not a sample car, not a partner car that came from the partner\'s own fleet list), in one email a week (Monday), never a car that came from an owner application, and only a car that is ready: on the site, owner terms signed and its studio photos made (REQ-1102). To every address in the marketing audience, minus anyone unsubscribed, bounced, complained or suppressed. Queued at the marketing priority and spread over the days within the free email budgets. Switch: marketing_new_vehicle_enabled.',
  timing: 'Once a week, Monday, with the new cars of the week',
  subject: '{{headline}}',
  preheader: '{{preheader_text}}',
  ref: 'New cars',
  body: [
    hero('New in the fleet', '{{headline}}', 'Hi {{first_name}}, we just added these cars to the CarmaCars fleet. Be one of the first to drive them.'),
    rows('cars', '{{name}}', '{{meta}}', '{{url}}', 'image'),
    button('See every car', '@cars'),
    small('Sending a request is free. We reply with a firm offer; nothing is charged until you approve, sign and pay. Questions? Reply to this email.'),
  ],
  sample: {
    headline: '2 new cars in the fleet',
    preheader_text: 'From $59 a day. Ready to book now.',
    cars: [
      { image: 'https://carmacars.ca/sample-photos/sedan.jpg', name: '2024 Mercedes-Benz C 300', meta: 'From $129 a day. 5 seats, automatic.', url: 'https://carmacars.ca/cars/mercedes-benz-c300' },
      { image: 'https://carmacars.ca/sample-photos/hatchback.jpg', name: '2023 Toyota Corolla', meta: 'From $59 a day. 5 seats, automatic.', url: 'https://carmacars.ca/cars/toyota-corolla' },
    ],
  },
};
