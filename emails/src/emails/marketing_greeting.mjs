import { hero, facts, button, when, notice, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'marketing_greeting',
  audience: 'renter',
  category: 'marketing',
  from: FROM.hello,
  digest: false,
  // REQ-613: no email address or phone number in the email; replies go to the marketing reply-to (contact@)
  noContact: true,
  help: '**Questions?** Reply to this email. We reply {{reply_time}}.',
  trigger: 'Holiday greeting (7769, REQ-1406, app.job_holiday_greetings): on the day of each holiday in Admin > Marketing > Promo calendar, Holiday greetings. Once per holiday to every address in the marketing audience, minus anyone unsubscribed, bounced or suppressed, with a car out or money owed, insurer renters and do-not-email bookings. With a small discount code and reward points; on a day of remembrance the words only. Current owners without a WhatsApp group and active staff get the approved words and their points, never a code, on the ten holidays of REQ-1534.',
  timing: 'On each holiday, in the marketing hours',
  subject: '{{greeting}}',
  preheader: '{{preheader_text}}',
  ref: 'Greeting',
  body: [
    hero('{{holiday_name}}', '{{greeting}}', 'Hi {{first_name}}, {{message}}'),
    when('has_points', notice('info', 'A gift on your profile', 'We added {{points_text}} to your CarmaCars Rewards. See them under Rewards when you sign in.')),
    when('has_offer', [
      facts(['Your code', '{{promo_code}}'], ['Saves', '{{discount_text}}'], ['Book by', '{{ends_text}}']),
      button('Choose a car', '@cars'),
      small('Enter the code on the request form. One code per rental, once per person. Sending a request is free: nothing is charged until you approve, sign and pay.'),
    ]),
  ],
  sample: {
    holiday_name: 'New Year\'s Day',
    greeting: 'Happy New Year',
    message: 'thank you for being part of our year. We wish you a safe, healthy and happy new one, with good roads ahead.',
    preheader_text: 'A small gift from us: 5% off the rental charge, up to $50.',
    has_points: true,
    points_text: '100 points',
    has_offer: true,
    promo_code: 'NEWYEARGIFT27',
    discount_text: '5% off the rental charge, up to $50',
    ends_text: 'Fri, Jan 15, 2027',
  },
};
