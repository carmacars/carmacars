import { hero, small, facts, list, button, notice, when } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'admin_money_sync_due',
  audience: 'staff_admin',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'REQ-977 (6462, co-owner doc 2 edit 27): on the sync day each month (Admin > Settings > Program, "Monthly money sync day", the 1st by default) the site raises the To do "Sync the month\'s company account transactions to the site" and emails each Admin. Once a month; the To do stays until someone marks the month synced.',
  timing: 'Once a month, on the sync day, about 9 am Toronto',
  subject: 'Sync {{sync_month}} company account transactions to the site',
  preheader: '{{unmatched_count}} payments are not matched to a booking yet.',
  ref: 'Money sync {{sync_month}}',
  body: [
    hero('Monthly money sync', 'Sync the month\'s company account transactions to the site', 'It is the sync day for {{sync_month}}. Bring the bank and Airwallex activity onto the site so every payment sits on its booking.'),
    facts(
      ['Month', '{{sync_month}}'],
      ['Not matched yet', '{{unmatched_count}}'],
      ['Receipts logged this month', '{{receipts_count}}'],
    ),
    when('missed_text', [notice('warning', 'A month was missed', '{{missed_text}}')]),
    list(
      'Import the bank statement lines (Finance > Bank lines) and the Airwallex payouts.',
      'Open Unmatched payments and match each one to its booking (two clicks), or set it aside with a reason.',
      'Log any receipts still in pockets or email (Expenses > Log a receipt).',
      'Mark the month synced on the To do or on Finance.',
    ),
    button('Open unmatched payments', '@admin_finance_unmatched'),
    small('Sent on the sync day each month. Change the day in Program settings.'),
  ],
  sample: { sync_month: 'November 2026', unmatched_count: '4', receipts_count: '17', missed_text: '' },
};
