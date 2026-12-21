import { hero, p, small, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'lead_welcome',
  audience: 'renter',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-691 (5650): a person sends a message on carmacars.ca (a new contact lead with an email address). Sent at once, once per lead, in plain human words. The same lead also gets a text (when it has a phone number) and a very short missed call from the business line.',
  timing: 'Immediate',
  subject: 'Got your message, {{first_name}}',
  preheader: 'A real person on our team is reading it now.',
  ref: 'Contact',
  body: [
    hero('Contact', 'Thanks, {{first_name}}', 'We got your message.'),
    p('A real person on our team is reading it now and will get back to you shortly, usually within a few minutes during the day.'),
    p('If you want to add anything, just reply to this email. It reaches the same person.'),
    button('See our cars', '@cars'),
    small('If you did not write to CarmaCars, you can ignore this email.'),
  ],
  sample: { first_name: 'Sam' },
};
