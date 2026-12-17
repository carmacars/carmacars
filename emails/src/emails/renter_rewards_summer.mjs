import { hero, button, list, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_rewards_summer',
  audience: 'renter',
  category: 'marketing',
  from: FROM.hello,
  digest: false,
  trigger: 'CarmaCars Rewards notices (migration 5980, hourly job): once a year, 3 weeks before summer begins (from May 31 to June 20), to every renter with a Rewards account who has finished a rental and has not unsubscribed. The link opens the cars page with the direct-booking points. Once per renter and year (the dedupe key is the renter and the year). Marketing: only while the renter has not unsubscribed. Switch: Admin > Settings > Rewards, Emails and notices (on by default).',
  timing: '3 weeks before summer, once a year',
  subject: 'Book direct for summer: your points and your upgrade are on us',
  preheader: 'Summer weekends go first. Book on carmacars.ca.',
  ref: 'Rewards',
  body: [
    hero('Summer', 'Summer is 3 weeks away, {{first_name}}', 'Book direct on carmacars.ca and earn points on every rental. You have {{points_balance}} points, worth {{points_value}}.'),
    button('Choose a car', '@cars'),
    list('Summer weekends and long weekends go first: book early for the car you want.', 'Booking direct earns Rewards points that come off your next rental.', 'Know someone who needs a car? Share your Rewards link: you both earn points on their first rental.'),
    small('You get this once a year because you rented with us before.'),
  ],
  sample: { first_name: 'Sam', points_balance: '1,240', points_value: '$62.00' },
};
