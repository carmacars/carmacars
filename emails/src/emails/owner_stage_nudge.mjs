import { hero, p, small, button, facts, when, notice } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_stage_nudge',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'By itself on day 2, 5 and 10 of a step that waits on the owner (REQ-1374, app.owner_step_remind; at most one a day for each owner, never someone who asked us to stop), and when a person presses Nudge: a salesperson, customer service, Fleet or an Admin pressed Nudge on the Owner pipeline or the owner\'s page. Reminds the owner of the one next step of their car. At most once in 10 minutes per car.',
  timing: 'Day 2, 5 and 10 of a step, or when staff press Nudge',
  subject: 'Reminder: {{stage_label}} for your {{vehicle_name}}',
  preheader: '{{why_text}} {{expected}}.',
  ref: 'Owner onboarding',
  body: [
    hero('Reminder', 'One step and your car moves on', 'Hi {{first_name}}, your {{vehicle_name}} is waiting on this step from you. {{why_text}}'),
    facts(
      ['Step', '{{stage_label}} ({{step_number}} of {{step_total}})'],
      ['To do', '{{action_text}}'],
      ['Have ready', '{{bring_text}}', 'has_bring'],
      ['How long', '{{expected}}'],
    ),
    when('has_blockers', notice('warn', 'Before you start', '{{blockers_text}}')),
    button('{{stage_label}}', '{{stage_url}}'),
    small('Something in the way, or changed your mind? Reply to this email and tell us. We will help, or stop the reminders.'),
    small('Sent by {{agent}}.'),
  ],
  sample: { first_name: 'Pat', agent: 'Darren', vehicle_name: '2021 Hyundai Sonata', stage_label: 'Upload your documents', why_text: 'ServiceOntario and the insurer ask for them.', has_bring: true, step_number: '5', step_total: '9',
    action_text: 'Upload: Driver\'s licence, Insurance slip', bring_text: 'Photos from your phone.', expected: 'About 5 minutes with your phone', has_blockers: false,
    blockers_text: '', stage_url: 'https://carmacars.ca/owner/vehicles/v-1#stages' },
};
