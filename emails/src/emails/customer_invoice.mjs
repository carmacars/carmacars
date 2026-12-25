import { hero, small, figure, facts, button, when, p } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'customer_invoice',
  audience: 'partner',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'REQ-978 (6461, co-owner doc 2 edit 25): an invoice to anyone (a person or a company, with or without a booking) is sent from Finance > Invoices > New invoice (Send by email), sent again, or reminded once before and once after its due date. The links open the invoice PDF and the page that pays it by card (when card payments are on).',
  timing: 'When Finance or an Admin sends it; the reminders on their days',
  subject: '{{reminder_line}} Invoice {{invoice_number}} from CarmaCars: {{invoice_total}}',
  preheader: 'Due {{due_on}}. Pay by card online, e-Transfer or cheque.',
  ref: 'Invoice {{invoice_number}}',
  body: [
    hero('Invoice', 'Invoice {{invoice_number}}', 'Hello {{first_name}}. Here is our invoice. The PDF lists every line.'),
    when('is_reminder', [p('{{reminder_line}} The balance is {{invoice_balance}}.')]),
    figure('Total due', '{{invoice_total}}', 'Due {{due_on}}. Please quote the invoice number with your payment.'),
    facts(
      ['Invoice', '{{invoice_number}}'],
      ['Due', '{{due_on}}'],
      ['Cheque payable to', '{{payee}}'],
      ['e-Transfer to', '{{etransfer}}'],
    ),
    button('View and pay the invoice', '{{pay_url}}'),
    p('Or open the PDF: {{pdf_url}}'),
    small('Questions about a line? Reply to this email.'),
  ],
  sample: {
    invoice_number: 'INV-000012', first_name: 'Sam', invoice_total: '$452.00', invoice_balance: '$452.00',
    due_on: 'Dec 25, 2026', payee: '18122211 Canada Inc.', etransfer: 'billing@carmacars.ca',
    pdf_url: 'https://carmacars.ca/api/partner-invoice/sample', pay_url: 'https://carmacars.ca/pay/invoice/sample', is_reminder: false, reminder_line: '',
  },
};
