import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';
import { trip, places, bookingPrice } from '../snippets.mjs';

export default {
  code: 'renter_booking_reminder',
  audience: 'renter',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'Reminders job (every 5 minutes): booking status is confirmed and the pickup time is 24 hours away. Sent once per pickup time. Not sent when the pickup is already inside the 2 hours of renter_pickup_soon (migration 0430), nor when the booking confirmation, which gives the date and time, went out within the reminder gap before this reminder would be due (Program settings, 12 hours by default, migration 0900). (Message template T5.)',
  timing: '24 hours before pickup',
  source: 'T5',
  subject: 'Tomorrow: your {{vehicle_name}} at {{pickup_time}}',
  preheader: 'Bring your original driver\'s licence.',
  ref: 'Booking {{booking_number}}',
  body: [
    hero('Pickup tomorrow', 'See you tomorrow at {{pickup_time}}', 'Your {{vehicle_name}} will be clean, fuelled and ready, {{first_name}}.'),
    keyfacts(
      { label: 'When', value: '{{pickup_date}}', sub: '{{pickup_time}}' },
      { label: 'Where', value: '{{pickup_place}}' },
    ),
    h('Bring these'),
    when('bring_card', [list('Your **original driver\'s licence**', 'The **physical card ending {{card_last4}}**, in your name')], [list('Your **original driver\'s licence**')]),
    notice('info', 'Deposit', '{{deposit_step}}'),
    when('verification_pending', [
      notice('alert', 'Your documents are not complete', 'Still missing: {{missing_items}}. Upload them today or we cannot release the car.'),
      button('Finish my documents', '@booking_verify'),
    ], [
      button('View pickup details', '@booking_pickup'),
    ]),
    small('If you are running late or need to change the time, reply to this email or call us before your pickup time.'),
  ],
  allowButtons: true,
  sample: { bring_card: true, deposit_step: '$500.00, a hold on your card on the day of pickup. We need it before the keys change hands.', verification_pending: false, missing_items: 'proof of coverage' },
};
