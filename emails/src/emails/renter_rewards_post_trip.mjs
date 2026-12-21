import { hero, button, list, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_rewards_post_trip',
  audience: 'renter',
  category: 'marketing',
  from: FROM.hello,
  digest: false,
  trigger: 'CarmaCars Rewards notices (migration 5980): one day after a rental closes and earns points (a trigger on reward_ledger, the rental line), for a renter who has not unsubscribed and whose booking is not marked Do not email. Once per booking (the dedupe key is the renter and the booking). Marketing: only while the renter has not unsubscribed. Switch: Admin > Settings > Rewards, Emails and notices (on by default).',
  timing: 'One day after a rental closes',
  subject: 'Thank you for renting with us, {{first_name}}',
  preheader: 'Book your next trip direct and keep earning points.',
  ref: 'Rewards',
  body: [
    hero('Thank you', 'Your trip is done, {{first_name}}', 'You have {{points_balance}} points, worth {{points_value}}, and they come off your next rental when you book direct.'),
    button('Book your next trip', '@cars'),
    list('Booking direct on carmacars.ca earns points; marketplaces do not.', 'Share your Rewards link: a friend rents, you both earn points.'),
    small('Not for you? Use the unsubscribe link below.'),
  ],
  sample: { first_name: 'Sam', points_balance: '1,240', points_value: '$62.00' },
};
