import { hero, p, small, button, link } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'contact_confirm',
  audience: 'renter',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-1104 (6699): a visitor leaves an email address anywhere on carmacars.ca or in the app (a form, the chat, the phone number box, the discount game, a request). Sent at once, at most once per address per day across every form, never to staff, owners, test accounts or an address that unsubscribed. The same person also gets a text when they gave a mobile number.',
  timing: 'Immediate',
  subject: 'We have your details, {{first_name}}',
  preheader: 'Thanks for getting in touch with CarmaCars.',
  ref: 'Contact',
  body: [
    hero('Contact', 'Thanks, {{first_name}}', 'We have your details.'),
    p('Thanks for {{what}}. A real person on our team will follow up if you asked us something, usually within a few minutes during the day.'),
    p('You can reply to this email at any time. It reaches the same team.'),
    button('See our cars', '@cars'),
    small('You get this one email because you left your details on carmacars.ca. If that was not you, you can ignore it.'),
    link('Stop these emails', '{{stop_url}}'),
  ],
  sample: { first_name: 'Sam', what: 'your message', stop_url: 'https://carmacars.ca/email/unsubscribe?token=sample' },
};
