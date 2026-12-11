import { hero, p, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_calendar_cancelled',
  audience: 'staff_field',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-322 (5472): a calendar cancellation (an .ics file, METHOD:CANCEL) of an event the person had an invite for: the field shift is cancelled or no longer theirs, or the interview call is cancelled, released or moved off its slot. Once per event per person. Sent by app.staff_calendar_sweep.',
  timing: 'Immediate, once, when the event is off',
  subject: '{{cancel_subject}}',
  preheader: '{{event_when}} is off your calendar.',
  ref: 'Calendar',
  body: [
    hero('Calendar', '{{event_title}}: cancelled', 'Hi {{first_name}}. This is off. The attached cancellation takes it off your calendar when you open it.'),
    facts(['Was', '{{event_when}}']),
    button('Open it', '{{event_url}}'),
    p('Your whole calendar, always up to date: Profile, Add to my calendar.'),
  ],
  sample: { cancel_subject: 'Cancelled: field shift, Tuesday, December 1', event_title: 'Field shift', event_when: 'Tuesday, December 1, 9:00 am to 5:00 pm Toronto time',
    event_url: 'https://carmacars.ca/staff/field/shifts' },
};
