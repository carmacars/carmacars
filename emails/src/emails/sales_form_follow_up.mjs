import { hero, p, button, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'sales_form_follow_up',
  audience: 'renter',
  category: 'marketing',
  from: FROM.hello,
  digest: false,
  // REQ-613: no email address or phone number in the email; replies go to the company reply-to
  noContact: true,
  help: '**Questions?** Reply to this email. We reply {{reply_time}}.',
  trigger: 'REQ-1500 (7934): the Sales agent follows up somebody who typed in a form and did not send it, or who has an account and never asked us anything. The words are the agent\'s, checked so they hold no phone number or email address. They asked us nothing, so it is a marketing email with an unsubscribe link, and one stop ends the texts too.',
  timing: 'A follow-up of the Sales agent, in the marketing hours',
  subject: 'Still looking for a car?',
  preheader: 'A short note from CarmaCars.',
  ref: 'Your car',
  body: [
    hero('Your next car', 'Still looking for a car?', 'Hi {{first_name}}. You gave us your email address on carmacars.ca. Here is a short note from our team.'),
    { ...p('{{answer_text}}'), pre: true },
    button('See the cars', '@cars'),
    small('Nothing is booked until you approve an offer, sign and pay. Do you not want these notes? Press Unsubscribe below and we stop, texts too.'),
  ],
  sample: {
    first_name: 'Sam',
    answer_text: 'The 2022 Toyota RAV4 is free from January 8 to 11 for $89 a day before tax. Do you want it? https://carmacars.ca/cars',
  },
};
