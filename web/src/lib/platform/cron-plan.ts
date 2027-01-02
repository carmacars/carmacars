// Release 42: the minute tick on the company's server (scripts/vps-server.mjs), the same plan as the Worker's cron
// trigger (custom-worker.ts scheduled): which of the app's protected job routes a tick asks for. Pure and without
// imports that run (the type import is erased), so the Node server and the unit test share it.
// Keep in step with custom-worker.ts scheduled while both hosts exist; src/lib/platform/cron-plan.test.ts lists the jobs.
import type { JobsDue } from '../edge/cron-gate.ts';

export interface JobCall { path: string; body?: string }

/** The jobs of a five-minute tick (plan.full), in the Worker's order; none on the minutes between (those only ask the
 *  database which notices are due, src/lib/edge/notify-kick.ts kickNow). */
export function jobsForTick(plan: { full: boolean; minute: number }, due: JobsDue, pushDue: boolean): JobCall[] {
  if (!plan.full) return [];
  const jobs: JobCall[] = [];
  const add = (on: unknown, path: string, body?: string) => { if (on) jobs.push(body ? { path, body } : { path }); };
  add(due.listing, '/api/jobs/listing');
  add(due.seo, '/api/jobs/seo');
  add(due.phone, '/api/jobs/phone');
  // REQ-1468 (7867): an e-Transfer the code could not place: a renter may be waiting for it
  add(due.etransfers, '/api/jobs/etransfers');
  // REQ-1562 (8015): outreach pages to check and letters that may go now
  add(due.outreach, '/api/jobs/outreach');
  add(due.interviews, '/api/jobs/interviews');
  add(pushDue, '/api/jobs/push');
  add(due.reviews, '/api/jobs/reviews');
  add(due.meet, '/api/jobs/meet');
  add(due.gsc, '/api/jobs/gsc');
  add(due.ads, '/api/jobs/ads');
  // REQ-1173 (7220): the daily live check of the reply channels
  add(due.reply_probe, '/api/jobs/reply-probe');
  // REQ-1408 (7777): the scripts and security headers of the payment pages, once a day
  add(due.payment_page, '/api/jobs/payment-page');
  // REQ-1282 (7401): the renters' IDs waiting for a decision
  add(due.id_review, '/api/jobs/id-review');
  add(due.car_values, '/api/jobs/car-values');
  // a car put on or taken off the site in the database alone: the route rebuilds only when the fleet's signature changed
  add(true, '/api/jobs/public-rebuild', '{"check":true}');
  // the monthly statement emails, once an hour: the first tick of each hour
  add(plan.minute < 5, '/api/jobs/statements');
  // the stamp cards in Apple and Google Wallet (queue 240): the first tick of each hour; the booking passes (REQ-351, 5845)
  // when a booking with a pass changed. The route does nothing until a wallet is set up.
  add(plan.minute < 5 || due.wallet, '/api/jobs/wallet');
  add(due.pdf, '/api/jobs/pdf');
  add(due.turo, '/api/jobs/turo-rematch');
  add(due.agreements, '/api/jobs/agreements');
  add(due.crm, '/api/jobs/partner-crm');
  add(due.deposits, '/api/jobs/deposits');
  // REQ-793 (6060): approved payouts sent through Airwallex and followed to paid or failed
  add(due.payouts, '/api/jobs/payouts');
  // REQ-1129 (6760): field staff expense cards frozen or unfrozen at Airwallex, their purchases read
  add(due.staff_cards, '/api/jobs/staff-cards');
  // REQ-1446: deposit releases, refunds and payouts that pass every item on their checklist
  add(due.money, '/api/jobs/money-auto');
  // REQ-1554 (8004): our 407 ETR bill paid from the Airwallex wallet
  add(due.bills, '/api/jobs/bills');
  // REQ-1552 (8034): tickets and notices that came by email or from a return, read
  add(due.notices, '/api/jobs/notices');
  // REQ-1451 (7838): paid Protection Plans get their RentalCover policy, or a To do to buy it
  add(true, '/api/jobs/cover');
  // REQ-1527 (8028): licences due for a check with the province; nothing without the service's key
  add(true, '/api/jobs/licence-province');
  // the retention purge once an hour on the second tick, the usage guard on the third
  add(plan.minute >= 5 && plan.minute < 10, '/api/jobs/purge');
  add(plan.minute >= 10 && plan.minute < 15, '/api/jobs/usage');
  return jobs;
}

/** REQ-1059 (Dec 20): the jobs of a tick start this far apart, not all at once. Started together (about 15 job routes in the
 *  web's own process at :00 of every fifth minute) they stalled the public pages: 30 days of "the database is busy" errors
 *  were twice as many in the 20 s after the tick as in any other 20 s, with the database itself idle (Dec 19 23:40Z). */
export const TICK_STEP_MS = 4_000;

/** When each job of a tick starts, in ms after the tick: one every TICK_STEP_MS, in the plan's order. */
export function tickStarts(jobs: JobCall[], stepMs = TICK_STEP_MS): Array<JobCall & { at: number }> {
  return jobs.map((j, i) => ({ ...j, at: i * stepMs }));
}

/** Whether this process runs the tick: only with CRON_ENABLED=1, so the server never runs the jobs a second time while
 *  the Worker's cron trigger still does (docs/hosting/off-cloudflare.md, the cutover order). */
export function cronEnabled(e: Record<string, string | undefined> = process.env): boolean {
  return ['1', 'true', 'yes', 'on'].includes((e.CRON_ENABLED ?? '').trim().toLowerCase());
}
