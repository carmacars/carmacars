import { hero, p, small, button, link, when } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_auto_reply_email',
  audience: 'renter',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-732 (5587): someone emailed one of the auto-reply inboxes (help@ by default) with a basic question the FAQ answers, or a person will answer it. The site accepts the email at once, the server\'s own AI takes the time it needs, and this email carries its answer to the sender. One email per question. It is the answer to what they asked, so it is transactional.',
  timing: 'Immediate once the AI has answered (a small model on the company\'s server: seconds to minutes)',
  subject: 'Re: {{question_subject}}',
  preheader: 'Our answer to your email.',
  ref: 'Your question',
  body: [
    hero('Your question', 'Our answer', 'Hi {{first_name}}. You wrote to CarmaCars. Here is our answer.'),
    p('{{answer_text}}'),
    when('for_owner', link('Open my owner portal', '@owner'), [button('See our cars', '@cars'),
    small('This answer was written automatically from our FAQ. Reply to this email and a person will help you. Nothing is booked until you approve an offer, sign and pay.')]),
  ],
  sample: {
    first_name: 'there', for_owner: false, question_subject: 'Do you rent to drivers under 21?',
    answer_text: 'Drivers must be 21 or older. Drivers 18 to 20 can rent only the cars marked for them, with a young driver fee. You need a full Ontario licence.',
  },
};
