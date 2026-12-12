import { hero, p, small, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_rideshare_docs_ready',
  audience: 'renter',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'REQ-1024: staff upload the insurance slip and the safety certificate a renter asked for (rideshare or delivery documents) and mark the request ready.',
  timing: 'Immediate, when staff mark the request ready',
  subject: 'Your rideshare documents are ready: booking {{booking_number}}',
  preheader: 'The insurance slip and safety certificate for {{platforms_text}} are in your account.',
  ref: 'Booking {{booking_number}}',
  body: [
    hero('Rideshare documents', 'Your documents are ready', 'Hi {{first_name}}, the documents you asked for on booking {{booking_number}} are ready to download.'),
    facts(
      ['For', '{{platforms_text}}'],
      ['Ready to download', '{{documents_text}}'],
    ),
    p('Open your booking to download each one. The agreement copy, the coverage letter and the vehicle letter are there too.'),
    button('Open my documents', '@booking_rideshare'),
    small('Check each platform\'s own vehicle rules too. Reply to this email if a platform asks for anything else.'),
  ],
  sample: { booking_number: 'CC-10482', platforms_text: 'Uber, Lyft', documents_text: 'Insurance slip, Safety certificate' },
};
