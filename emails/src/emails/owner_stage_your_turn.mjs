import { hero, p, small, button, facts, when, notice } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_stage_your_turn',
  audience: 'owner',
  category: 'transactional',
  from: FROM.owners,
  digest: false,
  trigger: 'Owner pipeline (r50, migration 4511): a car of the owner reached a stage of its onboarding that waits on the owner (finish the application, incorporate, sign, upload documents, the ServiceOntario transfer, the new ownership permit). Once per car and stage, from app.owner_stage_refresh (after any change, and the 15-minute sweep).',
  timing: 'When it becomes the owner\'s turn',
  subject: '{{stage_label}}: your next step for the {{vehicle_name}}',
  preheader: '{{why_text}} {{expected}}.',
  ref: 'Owner onboarding',
  body: [
    hero('Step {{step_number}} of {{step_total}}', '{{stage_label}}', 'Hi {{first_name}}, your {{vehicle_name}} needs one thing from you. {{why_text}}'),
    facts(
      ['To do', '{{action_text}}'],
      ['Have ready', '{{bring_text}}', 'has_bring'],
      ['Where', '{{where_text}}', 'has_where'],
      ['How long', '{{expected}}'],
      ['After this', '{{after_text}}', 'has_after'],
    ),
    when('has_blockers', notice('warn', 'Before you start', '{{blockers_text}}')),
    button('{{stage_label}}', '{{stage_url}}'),
    small('Not sure about something? Reply to this email with your question, or open your car\'s page: it answers the common ones for this step.'),
  ],
  sample: { first_name: 'Pat', vehicle_name: '2021 Hyundai Sonata', stage_label: 'Go to ServiceOntario', why_text: 'The registration has to change before the car can go on our commercial insurance.', has_bring: true, has_where: true, has_after: true, after_text: 'Upload the new ownership permit', step_number: '6', step_total: '9',
    action_text: 'Book a ServiceOntario appointment', bring_text: 'Your driver\'s licence, the original ownership permit, proof of insurance and the filled Form A.',
    where_text: 'Any ServiceOntario centre that does vehicle registration.', expected: '30 to 60 minutes at the counter', has_blockers: true,
    blockers_text: 'Get a Safety Standards Certificate at a licensed inspection station (about 1 hour)', stage_url: 'https://carmacars.ca/owner/vehicles/v-1#stages' },
};
