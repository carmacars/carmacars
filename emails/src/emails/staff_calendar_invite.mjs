import { hero, p, facts, button, when } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_calendar_invite',
  audience: 'staff_field',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-322 (5472): a calendar invite (an .ics file, METHOD:REQUEST, Toronto time) for one event the person is in: a field shift they claimed or were given (to that person), or a booked interview call (to every active Admin). One email per event per person; an update only when the start or the end changes. Sent by app.staff_calendar_sweep (the townhall job every 15 minutes, and at once when a shift or an interview changes).',
  timing: 'Immediate: once per event, and again only when its time changes',
  subject: '{{invite_subject}}',
  preheader: '{{event_when}}. Open the invite to add it to your calendar.',
  ref: 'Calendar',
  body: [
    hero('Calendar', '{{event_title}}', 'Hi {{first_name}}. This is in the attached calendar invite: open it and accept it to put it in your calendar.'),
    facts(
      ['When', '{{event_when}}'],
      ['What', '{{event_what}}'],
    ),
    when('is_update', p('The time changed. This replaces the invite you had: your calendar moves it once you open it.')),
    button('Open it', '{{event_url}}'),
    p('Your whole calendar, always up to date: Profile, Add to my calendar.'),
  ],
  sample: { invite_subject: 'Field shift: Tuesday, December 1, 9:00 am', event_title: 'Field shift', event_when: 'Tuesday, December 1, 9:00 am to 5:00 pm Toronto time',
    event_what: 'Your field shift: 2 tasks given to you', is_update: false, event_url: 'https://carmacars.ca/staff/field/shifts' },
};
