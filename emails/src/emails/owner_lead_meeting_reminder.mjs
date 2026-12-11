import { hero, p, facts, button, when, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_lead_meeting_reminder',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-787 (6040): the day before a call with an owner lead (when it was booked more than a day ahead), and again an hour before. Sent by app.meeting_reminders (the townhall job, every 15 minutes).',
  timing: 'The day before, and an hour before',
  subject: '{{reminder_lead}}',
  preheader: '{{meeting_when}}.',
  ref: 'Owner program',
  body: [
    hero('Your call', '{{reminder_lead}}', 'Hi {{first_name}}, a quick reminder of your call with CarmaCars.'),
    facts(
      ['When', '{{meeting_when}}'],
    ),
    when('is_video',
      p('It is a video call in your browser. Open the page a minute early and press Join, then allow the camera and the microphone.'),
      p('It is a phone call: we call you at the number you gave us.')),
    button('Open your call page', '{{meeting_url}}'),
    small('Something came up? Move or cancel the call on the same page.'),
  ],
  sample: { reminder_lead: 'Your call with CarmaCars is tomorrow', meeting_when: 'Tuesday, December 8, 2:00 pm to 2:30 pm Toronto time', is_video: true,
    meeting_url: 'https://carmacars.ca/meet/3f81c2a9' },
};
