// REQ-1367: the one answer at the top of a check-in: "Good to go", or "Not yet" with only what is missing and the one button
// that fixes it. Pure, so the rule is tested on its own. The database stays the gate: this only says it plainly.
export interface ReadyInput {
  signed?: boolean; drivers_accepted: boolean; coverage: boolean; calendar: boolean; identity: boolean; deposit: string;
}
export interface Money { open_cents: number; deposit_cents: number; pay_later: boolean; insurer: boolean; plan?: boolean; reported: 'rental' | 'deposit' | 'both' | null }
export type ReadyKey = 'stopped' | 'id' | 'agreement' | 'drivers' | 'rental' | 'payment' | 'deposit' | 'coverage' | 'tracker';
export interface Missing { key: ReadyKey; text: string; button?: string; to?: 'sign' | 'help' }

const DEPOSIT_OK = ['taken', 'waived', 'none', 'pending'];
const dollars = (cents: number) => `$${(cents / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const reported = (m: Money | null | undefined, part: 'rental' | 'deposit') => m?.reported === part || m?.reported === 'both';
/** Money still owed that nothing excuses: not reported by e-Transfer, not pay later, not the insurer's. */
const rentalOwed = (m?: Money | null) => !!m && m.open_cents > 0 && !reported(m, 'rental') && !m.pay_later && !m.insurer && !m.plan;

/** Where the money stands, shown under the answer whether or not anything is missing. What is missing is not repeated. */
export function moneyLines(m: Money | null | undefined, deposit: string): string[] {
  if (!m) return [];
  const out: string[] = [];
  if (m.open_cents <= 0) out.push('Rental: paid');
  else if (reported(m, 'rental')) out.push(`Rental: ${dollars(m.open_cents)} e-Transfer reported, not matched yet`);
  else if (m.pay_later) out.push(`Rental: ${dollars(m.open_cents)} to be paid later, an Admin approved it`);
  else if (m.plan) out.push(`Rental: ${dollars(m.open_cents)} left on the payment plan`);
  else if (m.insurer) out.push(`Rental: ${dollars(m.open_cents)}, the insurer pays`);
  if (deposit === 'taken') out.push(`Deposit: ${dollars(m.deposit_cents)} received`);
  else if (deposit === 'waived') out.push('Deposit: waived');
  else if (deposit === 'none') out.push('Deposit: none on this booking');
  else if (deposit === 'pending') out.push(`Deposit: ${dollars(m.deposit_cents)} still owed, the car may go`);
  return out;
}

export function missingAtDoor(ready: ReadyInput, door: { match: boolean; stopped: boolean; unattended: boolean; tracker?: boolean }, m?: Money | null): Missing[] {
  // not a match ends it: nothing else on the list matters until an Admin decides
  if (door.stopped) return [{ key: 'stopped', text: 'Not a match. Keep the keys: the office was told and will call you.' }];
  const out: Missing[] = [];
  // nobody stands at the car on an unattended handover: the database's own identity check is the answer there
  if (!ready.identity || (!door.match && !door.unattended)) out.push({ key: 'id', text: 'Check their ID' });
  if (ready.signed === false) out.push({ key: 'agreement', text: 'Agreement not signed', button: 'Sign on this phone', to: 'sign' });
  if (!ready.drivers_accepted) out.push({ key: 'drivers', text: 'Extra driver has not accepted the agreement', button: 'Sign on this phone', to: 'sign' });
  if (rentalOwed(m)) out.push({ key: 'rental', text: `Rental not paid: ${dollars(m!.open_cents)}`, button: 'Take the payment', to: 'help' });
  else if (!ready.calendar) out.push({ key: 'payment', text: 'Booking not confirmed: not paid', button: 'Take the payment', to: 'help' });
  if (!DEPOSIT_OK.includes(ready.deposit)) out.push({ key: 'deposit', text: `${ready.deposit === 'declined' ? 'Deposit card was declined' : reported(m, 'deposit') ? 'Deposit e-Transfer reported, not matched yet: call the office' : 'Deposit not taken'}${m ? `: ${dollars(m.deposit_cents)}` : ''}`, button: 'Take the deposit', to: 'help' });
  if (!ready.coverage) out.push({ key: 'coverage', text: 'Coverage not confirmed: call the office' });
  if (door.tracker === false) out.push({ key: 'tracker', text: 'Tracker is not reporting: see Tracker below' });
  return out;
}
