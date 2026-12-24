import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';
import { trip, places, bookingPrice } from '../snippets.mjs';

export default {
  code: 'renter_rental_started',
  audience: 'renter',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'Booking status changes to on_rent (the car is checked in: by field staff, by the renter, or recorded by an Admin). It names the signed condition report, the photos and the readings only when they exist (7446).',
  timing: 'Immediate',
  subject: 'Your rental has started',
  preheader: 'Return by {{return_time}} on {{return_date}}. Keep the 24-hour number handy.',
  ref: 'Booking {{booking_number}}',
  body: [
    hero('Rental started', 'The {{vehicle_name}} is yours. Drive safe.', 'You are checked in, {{first_name}}.{{#if pickup_saved}} {{pickup_saved}}{{/if}}'),
    keyfacts(
      { label: 'Return by', value: '{{return_date}}', sub: '{{return_time}}' },
      { label: 'Kilometres included', value: '{{km_allowance}}', sub: 'then {{overage_rate}} per km' },
    ),
    facts(
      ['Odometer at pickup', '{{odometer_out}}', 'has_odometer_out'],
      ['Fuel or charge at pickup', '{{fuel_out}}', 'has_fuel_out'],
      ['Deposit', '{{deposit_line}}'],
      ['Return place', '{{return_place}}'],
    ),
    button('View my booking', '@booking'),
    when('has_pickup_report', [
      link('View the check-in report', '@booking_condition_report'),
      p('Check the report today. If you spot a mark that is not on it, reply to this email with a photo right away.'),
    ], p('If you spot a mark on the car, reply to this email with a photo today.')),
    notice('alert', 'Breakdown or accident', 'Call our 24-hour line at **{{roadside_phone}}**. If anyone is hurt, call 911 first. Tell us about any accident within 24 hours.'),
    list(
      'Return the car with the same fuel or charge, and all keys.',
      'To keep the car longer, [extend in your booking](@booking_extend): it costs less than returning late.',
      'Only drivers named on the agreement may drive.',
    ),
  ],
  sample: { pickup_saved: 'Your signed condition report and the pickup photos are saved to your booking.', has_pickup_report: true, has_odometer_out: true, has_fuel_out: true, odometer_out: '18,240 km', fuel_out: 'Full', deposit_line: '$500.00 held on the card ending 4242' },
};
