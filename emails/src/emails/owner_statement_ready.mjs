import { hero, p, small, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'owner_statement_ready',
  audience: 'owner',
  category: 'transactional',
  from: FROM.billing,
  digest: false,
  trigger: 'An owner statement changes to issued: on the 10th of the month, after an admin approves the payout run, for the previous month. One statement and one email per owner, covering all their vehicles. (Message template T26, statement part.)',
  timing: '10th of each month',
  source: 'T26',
  subject: 'Your {{statement_month}} statement is ready',
  preheader: 'Log in to see your statement.',
  ref: 'Statement {{statement_number}}',
  body: [
    // 6608 (Abbas Dec 12): no amounts in the email; the owner logs in to see the statement
    hero('Monthly statement', 'Your {{statement_month}} statement is ready', 'Hi {{first_name}}, log in to see your statement, with every rental across your vehicles.'),
    button('View the statement', '@owner_statement'),
    p('[Download the statement (PDF)]({{statement_url}}). The download link works for {{link_expiry}}; the same statement is always in your account.'),
    small('If a line looks wrong, reply to this email and tell us which one.'),
  ],
  sample: { statement_month: 'November', statement_number: 'ST-2026-11-0031', first_name: 'Sam', statement_url: 'https://carmacars.ca/d/sample-statement-link', link_expiry: '7 days' },
};
