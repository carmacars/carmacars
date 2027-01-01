import { hero, p, small, h, rule, vehicle, keyfacts, figure, facts, price, compare, table, rows, button, link, notice, list, steps, when, each } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_field_job_soon',
  audience: 'staff_field',
  category: 'transactional',
  from: FROM.bookings,
  digest: false,
  trigger: 'A pickup or a delivery of a rental is about 3 hours away (the evening before, at 7 pm, when that is before 8 am). Sent once to the field staff member who holds the job, unless they were told about it in the last hour before.',
  timing: 'About 3 hours before the pickup',
  subject: 'Pickup {{job_day}} at {{job_time}}: {{job_booking}}, {{job_renter}}',
  preheader: '{{job_facts}}',
  ref: 'Job {{job_id}}',
  body: [
    hero('Coming up', 'Pickup {{job_day}} at {{job_time}}', 'Hi {{first_name}}. This pickup is yours.'),
    facts(
      ['Job', '{{job_type}}'],
      ['When', '{{job_date}}, {{job_time}}'],
      ['Where', '{{job_place}}'],
      ['Vehicle', '{{vehicle_name}}, plate {{vehicle_plate}}'],
      { label: 'Booking', value: '{{job_booking}}', when: 'job_booking' },
      { label: 'Renter', value: '{{job_renter}}', when: 'job_renter' },
      { label: 'Check-in', value: '{{job_check_in}}', when: 'job_check_in' },
      { label: 'Check-out', value: '{{job_check_out}}', when: 'job_check_out' },
      { label: 'Note from Fleet', value: '{{job_note}}', when: 'job_note' },
    ),
    button('Open the job', '@field_job'),
    list(
      'Have the car ready 30 minutes before a pickup.',
      'Hand over only to the renter, in person. Check the original licence and the physical card.',
      'Complete every line of the condition report and the full photo set, in order.',
    ),
    small('If you cannot do it, tell Fleet right away so the job can be reassigned.'),
  ],
  sample: {
    job_id: 'J-5521', job_type: 'Pickup handover', job_date: 'Fri, Oct 23', job_time: '10:00 am', job_day: 'today',
    job_place: 'Union Station, 65 Front Street West, Toronto', job_note: 'Meet at the taxi stand on the Front Street side.',
    job_booking: 'CC-10482', job_renter: 'Maya Okafor', job_check_in: 'Fri, Oct 23, 10:00 am', job_check_out: 'Mon, Oct 26, 10:00 am',
    job_facts: 'CC-10482, Maya Okafor. Deliver to Union Station, 65 Front Street West, Toronto. 2024 Honda Civic Sport. Check-in Fri, Oct 23, 10:00 am. Check-out Mon, Oct 26, 10:00 am.',
  },
};
