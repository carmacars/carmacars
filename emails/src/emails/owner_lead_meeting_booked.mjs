import { hero, p, facts, button, when, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_lead_meeting_booked',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-787 (6040): a call with an owner lead is booked (by the lead on their booking page, or by staff), and again when its time or call type changes. Carries the calendar invite (an .ics file, METHOD:REQUEST, Toronto time); an update is the same event with a higher SEQUENCE. No staff email address or phone number is in it (REQ-613). Sent by app.meeting_lead_sweep.',
  timing: 'Immediate: on booking, and on every change of time or call type',
  subject: '{{meeting_subject}}',
  preheader: '{{meeting_when}}. Open the invite to add it to your calendar.',
  ref: 'Owner program',
  body: [
    hero('Your call', 'You are booked, {{first_name}}', 'Your call with {{host_first}} from CarmaCars is in the attached calendar invite: open it to add it to your calendar.'),
    facts(
      ['When', '{{meeting_when}}'],
    ),
    when('is_video',
      p('It is a video call in your browser, on a phone or a computer. Open the page a minute early and press Join. You can share your screen.'),
      p('It is a phone call: we call you at the number you gave us.')),
    when('is_update', p('The time or the type of call changed. This replaces the invite you had.')),
    button('Open your call page', '{{meeting_url}}'),
    small('To move or cancel the call, use the same page.'),
  ],
  sample: { meeting_subject: 'Your call with CarmaCars, Tuesday, December 8, 2:00 pm', host_first: 'Marco', meeting_when: 'Tuesday, December 8, 2:00 pm to 2:30 pm Toronto time',
    is_video: true, is_update: false, meeting_url: 'https://carmacars.ca/meet/3f81c2a9' },
};
