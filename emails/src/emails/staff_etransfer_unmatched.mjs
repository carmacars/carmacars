import { hero, small, facts, button, notice } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_etransfer_unmatched',
  audience: 'staff_va_finance',
  also: ['staff_admin'],
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'R50 hotfix 2 (5350, REQ-038): an e-Transfer arrived (the bank email or an Interac text to the Quo line) and no booking was found by itself, or Finance sent its Check e-Transfer back. A Match e-Transfer To do is raised for Finance and the Admins. Immediate, once each time it needs a match.',
  timing: 'Immediate',
  subject: 'Match e-Transfer: {{etransfer_amount}} from {{etransfer_sender}}',
  preheader: '{{unmatched_reason}}',
  ref: 'e-Transfer {{etransfer_receipt}}',
  body: [
    hero('Match e-Transfer', '{{etransfer_amount}} from {{etransfer_sender}}', '{{etransfer_source}} shows an e-Transfer that is not on a booking yet. It is not recorded until you match it and confirm it.'),
    facts(
      ['Amount', '{{etransfer_amount}}'],
      ['Sender', '{{etransfer_sender}}'],
      ['Message', '{{etransfer_memo}}'],
      ['Received', '{{etransfer_receipt}}'],
      ['Why', '{{unmatched_reason}}'],
    ),
    button('Match it on Today', '@admin'),
    notice('info', 'One step', 'Match it to its booking: it becomes a Check e-Transfer you confirm in one tap. Or mark it not a booking payment, with the reason.'),
    small('Only the amount, the sender, the message and the reference are kept, never the email or text itself.'),
  ],
  sample: { etransfer_amount: '$1,240.50', etransfer_sender: 'Maya Okafor', etransfer_memo: 'car rental', etransfer_receipt: 'ER-1001',
    etransfer_source: 'The bank email', unmatched_reason: 'No booking number in its message and no open e-Transfer request of this amount from this sender' },
};
