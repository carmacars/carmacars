import { hero, p, steps, button, when, small } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'applicant_hired',
  audience: 'applicant',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'An Admin records Hire for a candidate after the interview call (Admin > Hiring, the candidate or the Calls tab) and sends the decision emails (Emails to send, Send all decision emails, now or at the time chosen; migration 0226). One email per candidate.',
  timing: 'When the Admin sends the decision emails',
  subject: 'Welcome to CarmaCars: your next steps',
  preheader: 'We would like you to join us as {{role_title}}.',
  ref: 'Careers',
  body: [
    hero('Careers', 'Welcome aboard, {{first_name}}', 'Thank you for the call. We would like you to join CarmaCars as {{role_title}}.'),
    p('Here is what happens next. You are not working right away: this gives you access to the staff portal, where you do your training and later see your schedule.'),
    steps(['Set up your account', 'You get an email from CarmaCars to set up your staff account: choose a password from the link in it.'],
      ['Do your training', 'Sign in and complete the CarmaCars Academy for your role (a few short lessons with a check at the end).'],
      ['See your schedule', 'Your Admin plans each week by hand and publishes it. Your shifts show in the portal once the week is published; there is nothing to claim.'],
      ['Say hello to the team', 'Once you are hired, send a message in the team chat (the Team group on WhatsApp, the link is in your portal). In each WhatsApp group, set your member tag to your name, a hyphen and your position, for example "Maria - Sales".']),
    when('schedule', p('Your schedule: {{schedule}}')),
    button('Open the staff portal', '@va_cs'),
    when('personal_note', p('{{personal_note}}')),
    small('Questions? Reply to this email and we will help.'),
  ],
  sample: { role_title: 'Sales and Customer Relations Coordinator (In person, Toronto)', personal_note: 'We loved your ideas for the dealership visits.', schedule: '6 days a week, Tuesday off, 8:00 am to 6:00 pm Toronto time. Breaks are at your discretion.' },
};
