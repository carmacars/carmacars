import { hero, p, button, small, list, each } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_rewards_tier_up',
  audience: 'renter',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'CarmaCars Rewards notices (migrations 3000, 6320): the renter reached a higher tier (Gold, Platinum, Black by points earned in the last 12 months; Gold also when the profile is complete and the ID is verified, REQ-852). Once per tier in 12 months (the dedupe key is the renter, the tier and the day). Switch: Admin > Settings > Rewards, Emails and notices (on by default).',
  timing: 'When the renter reaches a new tier',
  subject: 'You are {{tier_name}} now',
  preheader: 'Thank you for renting with CarmaCars. Here is what {{tier_name}} brings.',
  ref: 'Rewards',
  body: [
    hero('Rewards', 'Welcome to {{tier_name}}, {{first_name}}', '{{tier_reason}}'),
    p('What your tier gives you:'),
    each('perks', [list('**{{label}}**: {{detail}}')]),
    button('See my rewards', '{{rewards_url}}'),
    small('Your tier comes from points earned in the last 12 months ({{points_12m}} so far), or from a complete profile with a verified ID. Using points never lowers it.'),
  ],
  sample: {
    tier_name: 'Gold', points_12m: '1,240', tier_reason: 'Your profile is complete and your ID is verified, so Gold is yours. Thank you for trusting us with it.', rewards_url: 'https://carmacars.ca/account/rewards',
    perks: [{ label: 'Instant Book', detail: 'Book a car marked for instant booking without sending a request: it is yours at once, then you sign and pay.' }],
  },
};
