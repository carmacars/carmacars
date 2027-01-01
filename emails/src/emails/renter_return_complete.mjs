import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';
import { trip, places, bookingPrice } from '../snippets.mjs';

const CHECK = ['We check the car', 'If we find damage that was not visible at hand-back, we tell you within 48 hours, with photos.'];
const STATEMENT = ['You get an itemized statement', 'Within 7 business days, with the record for every line. Tolls and tickets can arrive later and are billed with a copy of the notice.'];

// REQ-1517: the deposit is named only when one is held, with the amount held (it once promised back a deposit nobody took)
export default {
  code: 'renter_return_complete',
  audience: 'renter',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'Booking status changes to returned (the car is checked out: by field staff, by the renter, or recorded by an Admin). It names the signed return report, the photos and the readings only when they exist (7446).',
  timing: 'Immediate',
  subject: 'Returned. Thanks for renting the {{vehicle_name}}',
  preheader: 'Checked out at {{checkin_time}}. Your statement follows within 7 business days.',
  ref: 'Booking {{booking_number}}',
  body: [
    hero('Check-out complete', 'The car is back. Thank you, {{first_name}}.', 'We checked out the {{vehicle_name}} on {{checkin_date}} at {{checkin_time}}.{{#if return_saved}} {{return_saved}}{{/if}}'),
    when('has_return_facts', facts(
      ['Odometer, out and in', '{{odometer_out}} to {{odometer_in}}', 'has_trip_km'],
      ['Distance driven', '{{km_driven}} of {{km_allowance}} included', 'has_trip_km'],
      ['Fuel or charge, out and in', '{{fuel_out}} to {{fuel_in}}', 'has_trip_fuel'],
      ['Noted at return', '{{return_findings}}', 'has_return_check'],
    )),
    h('What happens next'),
    when('has_deposit_held', steps(CHECK, STATEMENT,
      ['Your deposit is released', 'The {{deposit_amount}} deposit comes back within {{deposit_release_days}} business days of check-out, less any charges.'],
    ), steps(CHECK, STATEMENT)),
    button('View my booking', '@booking'),
    when('has_return_report', link('View the check-out report', '@booking_condition_report')),
    // r48 part 2 (3053): a tip for the team, optional
    h('Thank the team'),
    p('Happy with the service? You can add a tip for the people who looked after your rental: 10, 15 or 20%, or any amount.'),
    link('Add a tip', '@booking_tip'),
    // r35a: every way to earn reward points after a rental (the amounts are on the Rewards page, from Admin > Rewards)
    h('Earn reward points'),
    list('Review your rental on carmacars.ca, and add a photo of your trip for extra points', 'Review us on Google', 'Follow us on Instagram, TikTok and Facebook from your Rewards page', 'Refer a friend with your own link: you both earn when they complete their first rental', 'Book with us again: every rental after your first earns extra points'),
    link('See your rewards and your referral link', '@account_rewards'),
  ],
  sample: {
    checkin_date: 'Mon, Oct 26, 2026', checkin_time: '9:52 am', odometer_out: '18,240 km', odometer_in: '18,702 km',
    km_driven: '462 km', fuel_out: 'Full', fuel_in: 'Full', return_findings: 'Nothing to report',
    return_saved: 'Your signed return report and the return photos are saved to your booking.', has_return_report: true, has_deposit_held: true, has_return_check: true, has_return_facts: true, has_trip_km: true, has_trip_fuel: true,
  },
};
