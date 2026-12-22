import { hero, small, table, figure, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'staff_pay_statement',
  audience: 'staff_field',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'An Admin records the payment of a field staff member\'s pay for a monthly pay period, or Airwallex sends it (Admin > Money > Payroll; migrations 0165, 7349), or sends the statement again. One email to that staff member, at their own address, with the figures of their pay statement: gross pay, CPP, EI and income tax taken off, net pay (the PDF is in My pay).',
  timing: 'Immediate',
  subject: 'Your pay statement: {{period_label}}',
  preheader: '{{gross_total}}, {{payout_method}}, {{payout_date}}.',
  ref: 'Pay statement',
  body: [
    hero('Pay statement', 'Your pay for {{period_label}}', 'Hi {{first_name}}. Your pay for this period is recorded. The statement ({{statement_number}}) is in My hours.'),
    figure('Paid', '{{gross_total}}', '{{hours_total}} worked'),
    facts(
      ['How', '{{payout_method}}'],
      ['Date', '{{payout_date}}'],
      { label: 'Reference', value: '{{payout_reference}}', when: 'payout_reference' },
    ),
    table({
      each: 'pay_lines',
      cols: [
        { head: 'What', value: '{{what}}' },
        { head: 'Amount', value: '{{amount}}', align: 'right', strong: true },
      ],
    }),
    button('See my hours and statements', '{{hours_url}}'),
    small('For employees, CPP, EI and income tax are taken off and sent to the Canada Revenue Agency. If something looks wrong, reply to this email.'),
  ],
  sample: {
    period_label: 'October 2026', gross_total: '$605.59', hours_total: '32 h 00 min', payout_method: 'e-Transfer', payout_date: 'November 6, 2026',
    payout_reference: 'CA7xQ2', statement_number: 'PS-1001',
    pay_lines: [{ what: 'Hours: 32 h 00 min at $18.00', amount: '$576.00' }, { what: 'Commissions', amount: '$36.00' }, { what: 'Vacation pay', amount: '$24.48' },
      { what: 'Total before deductions', amount: '$636.48' }, { what: 'CPP', amount: '-$20.52' }, { what: 'EI', amount: '-$10.37' }, { what: 'Net pay', amount: '$605.59' }],
    hours_url: 'https://carmacars.ca/staff/field/hours',
  },
};
