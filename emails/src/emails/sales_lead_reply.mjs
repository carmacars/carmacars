import { hero, p, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'sales_lead_reply',
  audience: 'renter',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  // REQ-613: no email address or phone number in the email; replies go to the company reply-to
  noContact: true,
  trigger: 'REQ-923 (6441): a salesperson answers a lead that wrote to us by email (or any lead with an email address) with Quick reply on the lead page. The words are the salesperson\'s own, checked so they hold no phone number or email address. One email per press of Send. It is the answer to what the person asked, so it is transactional.',
  timing: 'Immediate, when the salesperson presses Send',
  subject: 'Re: {{question_subject}}',
  preheader: 'A reply from CarmaCars.',
  ref: 'Your question',
  body: [
    hero('Your question', 'A reply from CarmaCars', 'Hi {{first_name}}. You wrote to CarmaCars. Here is our reply.'),
    { ...p('{{answer_text}}'), pre: true },
    small('Reply to this email and we will help. Nothing is booked until you approve an offer, sign and pay.'),
  ],
  sample: {
    first_name: 'Sam', question_subject: 'Do you have an SUV for next weekend?',
    answer_text: 'Yes, we have three SUVs free next weekend. Send a request on the site and we reply with a firm offer.',
  },
};
