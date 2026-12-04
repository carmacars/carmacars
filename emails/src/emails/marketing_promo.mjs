import { hero, facts, button, when, notice, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'marketing_promo',
  audience: 'renter',
  category: 'marketing',
  from: FROM.hello,
  digest: false,
  // REQ-613: no email address or phone number in the email; replies go to the marketing reply-to (contact@)
  noContact: true,
  help: '**Questions?** Reply to this email. We reply {{reply_time}}.',
  trigger: 'Promo calendar campaign (5825, REQ-669, app.job_promo_calendar): a holiday, sale or GTA event promo whose discount, reward and end date an Admin has filled in, from its start (the email lead days before the promo starts). Once per promo and year, to every address in the marketing audience, minus anyone unsubscribed, bounced, complained or suppressed. Queued at the marketing priority and spread over the days within the free email budgets.',
  timing: 'Before each holiday, sale and event on the promo calendar',
  subject: '{{headline}}',
  preheader: '{{preheader_text}}',
  ref: 'Promo',
  body: [
    hero('{{promo_name}}', '{{headline}}', 'Hi {{first_name}}, {{lead_text}}'),
    facts(['Your code', '{{promo_code}}'], ['Saves', '{{discount_text}}'], ['Book by', '{{ends_text}}']),
    when('has_reward', notice('info', 'A reward in your account', '{{reward_text}}')),
    button('See the offer', '{{deal_url}}'),
    small('Enter the code on the request form. Sending a request is free: we reply with a firm offer, and nothing is charged until you approve, sign and pay.'),
  ],
  sample: {
    promo_name: 'Holiday sale',
    headline: 'Holiday sale: 15% off your rental',
    preheader_text: 'Use code HOLIDAYSALE until Mon, Dec 7, 2026.',
    lead_text: 'our holiday sale is on. Use the code below on any car.',
    promo_code: 'HOLIDAYSALE',
    discount_text: '15% off the rental charge',
    ends_text: 'Mon, Dec 7, 2026',
    has_reward: true,
    reward_text: 'Have a CarmaCars account? We added a $25 reward to it. See it under Rewards when you sign in.',
    deal_url: 'https://carmacars.ca/deals/holiday-sale',
  },
};
