import { hero, p, small, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_lead_meeting_link',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'REQ-787 (6040): Sales or an Admin presses Email the booking page on an owner lead. The page shows the free times of the person who sent it; the owner picks one, and a video call or a phone call. No staff email address or phone number is in it (REQ-613).',
  timing: 'Immediate',
  subject: 'Pick a time for your call with CarmaCars',
  preheader: 'Choose a time that suits you, by video or by phone.',
  ref: 'Owner program',
  body: [
    hero('Owner program', 'Let us talk about your car, {{first_name}}', '{{host_first}} from CarmaCars would like a short call about listing your car with us.'),
    p('Pick a time that suits you. Choose a video call in your browser (you can share your screen) or a phone call where we call you.'),
    button('Pick a time', '{{booking_url}}'),
    p('You can move or cancel the call from the same page at any time.'),
    small('If you did not ask about listing a car with CarmaCars, you can ignore this email.'),
  ],
  sample: { host_first: 'Marco', booking_url: 'https://carmacars.ca/meet/3f81c2a9' },
};
