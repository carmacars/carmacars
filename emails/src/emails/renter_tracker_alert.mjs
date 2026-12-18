import { hero, p, button, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'renter_tracker_alert',
  audience: 'renter',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  // REQ-613: no email address or phone number in the email
  noContact: true,
  trigger: 'REQ-1180 (7233): a tracker on a customer\'s own account (a person who uses CarmaCars trackers without renting) goes over the speed alert level, has a low battery, is unplugged from the car, or stops reporting. One email per alert; the same alert is also a push notification and is listed under My trackers.',
  timing: 'Immediate, when the tracker reports (or an hour after it stops, for no signal)',
  subject: '{{alert_title}}',
  preheader: 'An alert from your CarmaCars tracker.',
  ref: 'Your tracker',
  body: [
    hero('Tracker alert', '{{alert_title}}', 'Hi {{first_name}}. Your tracker "{{device_name}}" sent this alert.'),
    p('{{alert_detail}}'),
    button('See my trackers', '@account_trackers'),
    small('You can turn these emails and alerts off in your notification settings.'),
  ],
  sample: {
    first_name: 'Sam', alert_title: 'My Civic: over 140 km/h', device_name: 'My Civic',
    alert_detail: 'It reached 152 km/h at Dec 18, 3:12 PM.',
  },
};
