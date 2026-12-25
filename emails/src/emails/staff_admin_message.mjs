import { hero, p, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_admin_message',
  audience: 'staff_field',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-1379 (7676): an Admin writes to one staff member from the Admin connector (email_staff). It goes only to the address on the staff record. The subject and the words are the Admin\'s own. One email per confirmed preview.',
  timing: 'When the Admin confirms (after the person\'s own quiet hours)',
  subject: '{{message_subject}}',
  preheader: 'A message from the CarmaCars team.',
  ref: 'Staff message',
  body: [
    hero('Staff message', '{{message_subject}}', 'Hi {{first_name}}. This is a message from the CarmaCars team.'),
    { ...p('{{message_text}}'), pre: true },
    small('Reply to this email if you have a question.'),
  ],
  sample: {
    first_name: 'Sam', message_subject: 'We need your payout details',
    message_text: 'Your pay for November is ready, but we do not have a bank account to send it to.\n\nPlease sign in to your staff portal, open My pay and add your account. Your pay goes out by itself once it is saved.',
  },
};
