import { hero, p, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_lead_meeting_cancelled',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-787 (6040): a call with an owner lead is cancelled (by the lead or by staff). Carries the calendar cancellation (an .ics file, METHOD:CANCEL) so the event comes off their calendar. Sent by app.meeting_lead_sweep.',
  timing: 'Immediate, once, when the call is cancelled',
  subject: '{{cancel_subject}}',
  preheader: '{{meeting_when}} is off your calendar.',
  ref: 'Owner program',
  body: [
    hero('Your call', 'Your call is cancelled, {{first_name}}', 'The attached calendar update takes it off your calendar.'),
    facts(
      ['Was', '{{meeting_when}}'],
    ),
    p('Want to talk another time? Pick a new time on your call page.'),
    button('Pick a new time', '{{meeting_url}}'),
  ],
  sample: { cancel_subject: 'Cancelled: your call with CarmaCars, Tuesday, December 8', meeting_when: 'Tuesday, December 8, 2:00 pm to 2:30 pm Toronto time',
    meeting_url: 'https://carmacars.ca/meet/3f81c2a9' },
};
