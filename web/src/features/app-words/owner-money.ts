// The words of this area's pages, read by the website's page and the app's screen alike (REQ-844 APP+WEB rule: one
// copy, so a change shows in both). No imports. Owner money: Money (statements, payouts, invoices), a statement, an
// invoice and paying it, Banking, Rewards.

// ---------------------------------------------------------------- Money
export const MONEY = {
  title: 'Money',
  tabs: { statements: 'Statements', payouts: 'Payouts', invoices: 'Invoices' }
};

/** 6740 (REQ-1061): what the owner's payout still waits for, each step a link */
export const PAYOUT_WAITING = { title: 'Your payout goes out once you:' };

/** app links: the web path of a step to the app's own route */
export const payoutStepRoute = (href: string) => href === '/owner/account?tab=banking' ? '/owner/banking' : href === '/owner/account' ? '/owner/profile' : href;

export const STATEMENTS = {
  purpose: (payoutDay: string) => `One statement a month with the booking behind every number. Paid out on the ${payoutDay} for the month before.`,
  chart: 'Payouts by statement month',
  paidOutIn: (year: string) => `Paid out in ${year}`,
  latest: 'Latest statement',
  listLabel: 'Statements',
  payoutOn: (day: string) => `Payout ${day}`,
  paid: 'Paid',
  approved: 'Approved',
  empty: (payoutDay: string) => `Your first approved statement appears here after the month ends; the month so far is above. Payouts are made on the ${payoutDay}.`
};

export const MTD = {
  approved: 'The statement for this month is approved:',
  approvedPayout: (payout: string, day: string) => `, payout ${payout} on ${day}.`,
  soFar: (month: string) => `${month} so far`,
  provisional: 'Provisional',
  lead: 'Worked out live from the rentals finished so far this month. The numbers can still change until CarmaCars approves the statement after the month ends.',
  ownerRevenue: 'Owner Revenue',
  revenueShare: 'Revenue Share',
  deductions: 'Fees and deductions',
  kickbacks: 'Referral kickbacks',
  broughtForward: 'Balance brought forward',
  expected: 'Expected payout',
  on: (day: string) => ` on ${day}`,
  unavailable: 'The month so far cannot be worked out right now. Your approved statements are below.',
  nothing: 'Nothing finished yet this month.',
  heldBack: (n: number) => `${n === 1 ? 'One more rental' : `${n} more rentals`} finished this month will show with the approved statement, which includes them.`,
  underWay: 'Still under way',
  joins: 'These join the month once the car is back.',
  unavailableBooking: 'Booked',
  onRent: 'On rent',
  booked: 'Booked'
};
/** The month to date's line names (0151). */
export const MTD_LINE: Record<string, string> = { rental: 'Rental', turo_trip: 'Turo trip', fees_deducted: 'Fees', late_fee: 'Late fee', owner_cost: 'Cost', credit: 'Credit', kickback: 'Referral kickback', later_revenue: 'Credit', flat_payment: 'Flat monthly payment' };

export const EXTRAS = {
  title: (from: string, to: string) => `Repairs and partner credits on your cars, ${from} to ${to}`,
  nothing: 'Nothing on your cars this year.',
  paidBy: 'paid by'
};

export const FLEET_LEASE = {
  title: 'Your fleet lease',
  statements: 'Statements',
  leases: (n: number) => `CarmaCars leases ${n} of your cars for `,
  aMonth: ' a month in all. ',
  next: 'Next payment: ',
  forMonthBefore: ', for the month before. ',
  noFees: 'You pay CarmaCars no fees: no invoices, no debits.',
  head: ['Car', 'Tier', 'Lease a month', 'On the lease since', 'Next payment'] as const,
  troubled: 'Troubled',
  regular: 'Regular',
  waiting: 'Waiting for our check',
  noCar: 'No car yet.',
  addCar: 'Add a car',
  foot: 'The tier of each car is set when you add it and does not change. Part months are paid by the day. The ServiceOntario forms each car needs (the lease to CarmaCars, and the transfer into your corporation when it is not registered to it yet) are filled in for you:',
  documents: 'Documents'
};

export const PAYOUTS = {
  purpose: (next: string) => `Money we sent you. Next payout date: ${next}.`,
  howSummary: 'When and how we pay you',
  how: (payoutDay: string) => `Paid on the ${payoutDay} of each month for the month before, by bank transfer to your account on file (Account, Banking).`,
  paidToDate: 'Paid to you to date',
  next: 'Next payout',
  nextOn: (day: string) => `On ${day}`,
  onStatement: 'Amount on your statement',
  overdue: 'Due and being sent',
  every: 'Every payout',
  listLabel: 'Payouts',
  monthly: 'Monthly payout',
  empty: 'No payouts yet.',
  mergedInto: (month: string) => `Merged into the ${month} payout`
};
export const PAYOUT_STATUS: Record<string, string> = { draft: 'Being prepared', pending_approval: 'Being prepared', approved: 'Approved', sent: 'Sent', paid: 'Paid', failed: 'Failed, we will contact you', cancelled: 'Cancelled', merged: 'Merged into a later payout' };

export const INVOICES = {
  purpose: 'Your program fees, one invoice per vehicle. Pay one that is due from its page.',
  howSummary: 'How billing works',
  how: (debitDay: string, lateFeeRule: string) => `The upfront invoice is the first and last month's Insurance Fee; the Tracker Install Fee has its own invoice. Fees are billed on the ${debitDay} of each month, rented or not, by pre-authorized debit. ${lateFeeRule}`,
  empty: 'No invoices yet. Your upfront invoice appears here once your terms are set.',
  listLabel: 'Invoices',
  issued: (day: string) => `Issued ${day}`,
  payNow: 'Pay now',
  /** REQ-1023: the owner combines their open invoices into one */
  combine: (n: number) => `Combine my ${n} open invoices into one`,
  combineHow: 'You get one invoice with each open invoice as a line, to pay with one e-Transfer or deposit. Each invoice keeps its own amount, and a payment counts once.',
  combineYes: 'Yes, combine them',
  /** REQ-1056: how open invoices are settled against the payout */
  choiceTitle: (n: number, amount: string) => n < 1 ? 'How should we handle your invoices?' : `You owe ${amount} on ${n} invoice${n === 1 ? '' : 's'}`,
  choiceDeduct: 'Take them off my payout',
  choicePayFirst: 'I will pay them first, then get my full payout',
  choiceNone: 'Pick one to get your payout.',
  choiceNowDeduct: 'They come off your next payout.',
  choiceNowPayFirst: 'Your payout waits until they are paid, then you get it in full.',
  choiceSaved: 'Saved.',
  cancel: 'Cancel'
};

// ---------------------------------------------------------------- one statement
export const STATEMENT = {
  title: 'Statement',
  back: 'Statements',
  kicker: (n: string, final: boolean) => `Statement ${n}${final ? ' · Final statement' : ''}`,
  lead: (payoutDay: string, debitDay: string) => `Payout date ${payoutDay}, for the revenue earned in this period. Fees are billed separately on the ${debitDay}.`,
  // REQ-1061 (6690): a payout past its date goes out once the owner is ready, never on a date already gone
  leadReady: 'Your payout is sent as soon as you finish the steps below.',
  leadLate: 'This payout is late: we are on it. You have nothing to do.',
  feeWaived: 'The management fee is waived on this statement. The next statement takes it again.',
  pdf: 'Download PDF',
  noRentals: 'No rentals ended this month.',
  flat: 'Flat monthly payment',
  ownerRevenue: 'Owner Revenue',
  revenueShare: 'Revenue Share',
  net: 'Net earnings',
  // the owner Dec 12: "I don't understand what the deductions thing is"
  deductions: 'Taken off your payout: invoices, fees and costs we paid for your car',
  vehiclePayable: 'Vehicle payable',
  across: 'Across your vehicles',
  totals: 'Totals',
  vehiclesPayable: 'Vehicles payable',
  kickbacks: 'Referral Kickbacks and shares earned',
  hst: 'HST on payout',
  broughtForward: 'Balance brought forward',
  stillOwed: 'Still owed on invoices',
  owing: 'Balance owing',
  payout: 'Payout',
  notCollected: '. Revenue counts when it is earned; we collect these bookings and nothing more is asked of you.',
  booking: (n: string) => `Booking ${n}`,
  paid: 'Paid',
  notYet: 'Not yet',
  scheduled: (day: string) => `Scheduled for ${day}`,
  method: 'Method',
  reference: 'Reference',
  // the line words of LineRow
  ref: { booking: (n: string) => `Booking ${n}`, invoice: (n: string) => `Invoice ${n}`, from: (car: string) => `From ${car}` },
  flatKeeps: 'Flat monthly payment: CarmaCars keeps the rental',
  span: (a: string, b: string) => `${a} to ${b}`,
  rentalCharge: (v: string) => `Rental Charge ${v}`,
  mileage: (v: string) => `mileage ${v}`,
  refunds: (v: string) => `refunds ${v}`,
  chargebacks: (v: string) => `chargebacks ${v}`,
  kickback: (v: string) => `Referral Kickback ${v}`,
  staff: (v: string) => `Staff commission ${v}`,
  expenses: (v: string) => `Booking expenses ${v}`,
  revenue: (v: string) => `Owner Revenue ${v}`,
  share: (pct: string) => `Revenue Share for this booking ${pct}%`,
  turoGross: (v: string) => `Turo gross ${v}`,
  turoFees: (v: string) => `Turo fees ${v}`,
  onRevenue: (v: string, points: string) => `on revenue ${v} at ${points} points`,
  feesHst: (v: string) => `Fees with HST ${v}`,
  lateFee: (v: string) => `Late Fee ${v}`
};
export const STATEMENT_LINE: Record<string, string> = { rental: 'Rental', turo_trip: 'Turo trip', withheld: 'Withheld (chargeback open)', fees_deducted: 'Unpaid Fees deducted', owner_cost: 'Owner cost deducted', refund_or_chargeback: 'Earlier refund or chargeback', arrears_moved: 'Arrears moved', kickback_earned: 'Referral Kickback earned', hst_on_payout: 'HST on payout', balance_brought_forward: 'Balance brought forward', credit: 'Credit', later_revenue: 'Credit', flat_payment: 'Flat monthly payment', referral_share: 'Referral share', invoice_owing: 'Still owed' };

// ---------------------------------------------------------------- one invoice
export const INVOICE = {
  title: 'Invoice',
  back: 'Invoices',
  kicker: (n: string) => `Invoice ${n}`,
  plate: (p: string) => `, plate ${p}`,
  issued: (day: string) => `. Issued ${day}.`,
  due: (day: string) => ` Due ${day}.`,
  voidTitle: 'Cancelled: nothing to pay',
  replacedBy: (n: string) => ` It is replaced by invoice ${n}.`,
  replaces: (n: string) => `This invoice replaces ${n}.`,
  /** REQ-1023: a combined invoice and the invoices on it */
  combinedCovers: 'Invoices on it',
  combinedHst: 'Each invoice includes its own HST.',
  split: 'Split back into separate invoices',
  splitHow: 'Each invoice stands alone again. Anything paid stays paid.',
  splitYes: 'Yes, split it',
  onCombined: (n: string) => `This invoice is also a line of combined invoice ${n}. Pay either one: a payment counts once.`,
  pdf: 'Download PDF',
  partlyPaid: 'Partly paid',
  stillPayByCard: ' You can still pay it now by card; we then do not debit it.',
  debitPaused: 'The automatic debit of this invoice is paused. Pay it from this page, or call us.',
  thanks: 'Thank you. Payment received.',
  paid: 'Paid',
  paidInAll: (v: string) => `${v} paid in all.`,
  receipt: (email: string | null) => ` A receipt is on its way to ${email ?? 'your email'}.`,
  upfrontHeld: 'Your first and last month\'s Insurance Fee are now held for this vehicle. The first pays the month it is enrolled; the last pays the month it leaves.',
  backToPortal: 'Back to the owner portal',
  processingTitle: 'Your debit is processing',
  processing: (amount: string, last4: string | null) => `${amount} from the account ending ${last4 ?? '----'}. A pre-authorized debit takes 3 to 5 business days to clear. We email you when it does; nothing else to do.`,
  pay: (amount: string) => `Pay ${amount}`,
  lastFailed: 'The last payment did not go through',
  tryAgain: 'Please try again or use another method.',
  nothingTitle: 'Nothing to pay online',
  nothing: (status: string) => `This invoice is ${status}. Questions: call or message us.`,
  offlineInstead: 'Paying by e-Transfer or direct deposit instead',
  covers: 'What this invoice covers',
  noHst: ', no HST',
  hst: (n: string | null) => `HST${n ? ` (${n})` : ''}`,
  lateFee: 'Late Fee (no HST)',
  total: 'Total',
  paidSoFar: 'Paid so far',
  balance: 'Balance',
  prorated: (billed: number, inMonth: number) => `Pro-rated: ${billed} of ${inMonth} days.`,
  trackerLater: 'The Tracker Install Fee is billed on its own invoice when trackers become available. ',
  dueMonthly: (lateFeeRule: string) => `Fees are due every month, rented or not. ${lateFeeRule} Registry, inspection and appraisal costs are not billed by CarmaCars: you pay them directly.`,
  payments: 'Payments',
  reversed: 'Reversed',
  received: 'Received',
  pending: 'Processing',
  failed: 'Did not go through'
};

/** OwnerPayForm: paying an owner invoice by card. */
export const PAY_FORM = {
  lead: 'Pay by card: Visa or Mastercard, paid at once.',
  test: 'Test mode: use a test card, for example 4242 4242 4242 4242.',
  name: 'Name on the card',
  number: 'Card number',
  exp: 'Expiry (MM / YY)',
  cvc: 'Security code',
  errName: 'Enter the name on the card.',
  errNumber: 'Enter the card number.',
  errExp: 'Use MM / YY.',
  errCvc: 'Enter the 3 or 4 digits.',
  approved: 'Card approved. Recording your payment.',
  notThrough: 'The payment did not go through.',
  /** REQ-1475: the card was approved and our own recording step failed: never "did not go through" */
  unconfirmed: 'Your card was approved, but this page could not confirm the payment. Do not pay again. Reload in a few minutes; if it still shows as due, call us.',
  declined: 'The payment was declined.',
  /** REQ-1475: the step failed before anything was approved */
  unreachable: 'We could not reach the card processor. Nothing was charged as far as we can see: reload before trying again.',
  noLoad: 'The payment form did not load. Reload the page.',
  sending: 'Sending',
  waitLoad: 'Wait for the card form to finish loading',
  lock: 'Payments are processed by Airwallex. We never see your full card number.'
};

/** PayOffline: e-Transfer and direct deposit (5110), on every invoice and pay page. */
export const PAY_OFFLINE = {
  title: 'Pay by e-Transfer or direct deposit',
  to: 'Interac e-Transfer to',
  toFallback: 'the email on your invoice',
  message: 'Message',
  amount: 'Amount',
  depositLead: 'Or by direct deposit (bank transfer), with ',
  depositRef: ' as the reference:',
  accountName: 'Account name',
  bank: 'Bank',
  institution: 'Institution',
  transit: 'Transit',
  account: 'Account',
  foot: 'We mark it paid when it arrives, usually the same business day.'
};

// ---------------------------------------------------------------- Banking
export const BANKING = {
  title: 'Account',
  purpose: 'Where we pay you, and how your fees are paid.',
  whereTitle: 'Where we pay you',
  inUse: 'In use',
  verified: 'Verified',
  noneYet: 'No payout account in use yet.',
  eTransferTo: (email: string | null) => `e-Transfer to ${email}`,
  bankEnding: (last4: string | null) => `Bank account ending ${last4}`,
  verifying: (label: string, day: string) => `${label}: being verified (submitted ${day}).`,
  debitTitle: 'Automatic debit of your fees',
  bankAccount: 'Bank account',
  ending: (bank: string | null, last4: string | null) => `${bank ?? 'Account'} ending ${last4 ?? ''}`.trim(),
  nextDebit: 'Next debit',
  nextDebitOn: (amount: string, day: string) => `${amount} on ${day}`,
  noneScheduled: (notice: string, cycle: string) => `None scheduled. Notices go out on ${notice} for the ${cycle} debit.`,
  processing: 'Processing',
  status: 'Status',
  paused: 'Paused by CarmaCars. Pay your invoices from their page.',
  missing: 'No pre-authorized debit is set up. Until it is, an invoice due by debit comes off your next payout, or you pay it by card from its page.',
  refused: 'Bank debit is not available right now: Airwallex, our payment processor, does not offer it on our account yet. You have nothing to do. A fee due by debit comes off your next payout, or you pay it by card from its page.',
  inForce: 'The pre-authorized debit agreement you accepted',
  emailed: 'Airwallex emailed you a copy of it when your bank account was confirmed.',
  methodsTitle: 'Saved payment methods',
  card: 'Card',
  pad: 'Pre-authorized debit',
  methodLine: (bank: string | null, last4: string | null, isDefault: boolean, pending: boolean) => `${bank ?? ''} ending ${last4 ?? ''}${isDefault ? ', default' : ''}${pending ? ', being confirmed' : ''}`.trim(),
  none: 'None yet.',
  payByCard: ' You can always pay an invoice by card from its page before its debit day.'
};

/** OwnerCardForm (REQ-928): the card on file for the fees, saved on Airwallex. */
export const OWNER_CARD = {
  /** REQ-1475: saving a card charges nothing, so it never says "do not pay again" */
  notSaved: 'We could not reach the card processor and the card may not be saved. Reload this page to check.',
  add: 'Save a card for your fees',
  replace: 'Replace the card',
  lead: 'Nothing is charged now. We charge this card for an invoice, once, and email you each time. A new card replaces the one on file.',
  save: 'Save the card'
};

/** PayoutForm: where we pay you (submitPayoutAccount checks the same numbers). */
export const PAYOUT_FORM = {
  label: 'Payout details',
  how: 'How we pay you',
  bank: 'Bank transfer',
  etransfer: 'e-Transfer',
  holder: 'Account holder',
  institution: 'Institution number',
  transit: 'Transit number',
  account: 'Account number',
  accountHint: 'On a void cheque or in your bank app. Encrypted before it is stored.',
  email: 'e-Transfer email',
  security: 'We use the account you enter from your next payout, and email you each time it changes.',
  securityEtransfer: 'We check a new e-Transfer address before we use it, and email you that it changed.',
  receivedTitle: 'Received',
  received: 'Your next payout goes to this account. We emailed you that it changed.',
  receivedEtransfer: 'We check it before the first payout to it, and email you that it changed.',
  saving: 'Saving',
  submit: 'Submit payout details'
};

/** DebitSetupForm and MandateBlock: the pre-authorized debit (REQ-792). */
export const DEBIT_FORM = {
  agreeFirst: 'Tick the box to accept the pre-authorized debit agreement.',
  replace: 'Use another bank account',
  setUp: 'Set up pre-authorized debit',
  label: 'Set up pre-authorized debit',
  lead: 'Your bank details go to Airwallex, our payment processor, to confirm your account with two small deposits (1 to 3 business days). We do not keep them.',
  holder: 'Name on the bank account',
  institution: 'Institution number',
  transit: 'Transit number',
  account: 'Account number',
  agree: 'I accept the pre-authorized debit agreement above.',
  sending: 'Sending',
  save: 'Save the bank account',
  cancel: 'Cancel',
  mandateTitle: (kind: string) => `Pre-authorized debit agreement (${kind})`
};

// ---------------------------------------------------------------- Rewards
export const REWARDS = {
  title: 'Rewards',
  errorTitle: 'Your rewards did not load.',
  errorBody: 'Reload the page. Nothing was changed.',
  off: 'Owner rewards are not on for this account.',
  fleetEyebrow: 'While your car is out',
  fleetTitle: (pct: string) => `${pct} off another CarmaCars car`,
  fleetBody: 'On dates your own car is on rent, in service or in a claim. You drive; not on exotic or partner cars.',
  yourCode: 'Your code',
  copyCode: 'Copy the code',
  copied: 'Copied',
  making: 'Your code is being made. Come back in a minute.',
  downNow: 'One of your cars is out right now, so the code works for today.',
  availableNow: 'Your cars are available right now. The code works on dates one of them is out.',
  findCar: 'Find a car',
  repairTitle: 'Down for a repair we caused?',
  requested: (day: string) => `We have your request from ${day}. An Admin answers here and by email.`,
  approved: (code: string) => `Free upgrade approved: ${code}`,
  approvedBody: (amount: string, until: string | null, note: string | null) => `${amount} off a rental${until ? ` until ${until}` : ''}.${note ? ` ${note}` : ''}`,
  lastRequest: (note: string | null) => `About your last request: ${note ?? ''}`,
  askLead: 'Ask for a free upgrade to a car in a higher class. An Admin approves it.',
  ffEyebrow: 'Friends and family',
  ffTitle: (pct: string) => `${pct} off their first rental`,
  ffBody: (pct: string) => `Share your code, your link or your QR. You earn ${pct} of the rental charge on their first rental, on your statement.`,
  code: 'Code',
  link: 'Link',
  copyLink: 'Copy the link',
  qr: 'QR code of your friends and family link',
  rented: 'Friends who rented',
  earned: 'You earned',
  rentalsWith: 'Rentals with your code',
  youEarn: (amount: string) => `, you earn ${amount}`,
  shareLater: ', your share shows when the trip is complete',
  msEyebrow: 'Milestones',
  months: (n: number) => `${n} ${n === 1 ? 'month' : 'months'} with CarmaCars`,
  shipped: 'Shipped',
  gettingReady: 'Getting ready',
  ready: 'Ready',
  atMonths: (n: number) => `At ${n} months`,
  referEyebrow: 'Refer an owner',
  referTitle: (amount: string) => `${amount} credit`,
  referBody: (words: string, amount: string, from: string | null) => `When an owner you referred has been with us ${words} with a car live, ${amount} goes on your next statement.${from ? ` For owners referred from ${from} on.` : ''}`,
  referred: 'Owners you referred',
  nobody: 'Nobody yet. The owners you refer show here.',
  perksEyebrow: 'Yours as an owner',
  perksTitle: 'Birthday credit and perks',
  birthday: (amount: string) => `${amount} rental credit on your birthday.`,
  birthdayCode: (code: string, until: string | null) => `This year's code: ${code}${until ? `, until ${until}` : ''}.`,
  birthdayDay: 'Your code arrives on the day.',
  birthdayAsk: 'We do not have your birthday yet. Add it under ',
  account: 'Account',
  perks: 'Your perks',
  historyTitle: 'Your rewards so far',
  nothingTitle: 'Nothing yet.',
  nothingBody: 'Credits, kits and codes show here as you earn them.',
  rules: 'The rules'
};

/** RewardActions: redeem a kit, ask for an upgrade, cancel the request. */
export const REWARD_ACTIONS = {
  redeemMerch: 'Redeem my merch kit',
  redeemPremium: 'Redeem my premium kit',
  where: (name: string) => `Where to send your ${name}`,
  whereLead: 'Where should we send it?',
  whereBody: ' Check the address, then confirm.',
  parcelName: 'Name on the parcel',
  street: 'Street address',
  unit: 'Unit or suite',
  optional: '(optional)',
  city: 'City',
  province: 'Province',
  postal: 'Postal code',
  phone: 'Phone for the courier',
  size: 'Shirt size',
  sending: 'Sending',
  confirm: 'Confirm and redeem',
  notNow: 'Not now',
  ask: 'Ask for a free upgrade',
  askLabel: 'Ask for a free upgrade',
  askLead: 'Is your car being repaired for something CarmaCars caused?',
  askBody: ' Tell us which car and what happened. An Admin answers here and by email.',
  whichCar: 'Which car',
  choose: 'Choose',
  what: 'What happened',
  send: 'Send my request',
  cancel: 'Cancel my request'
};
export const SHIRT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'] as const;

/** The game card in Rewards (5151; shared by the renter, owner and staff Rewards). */
export const GAME = {
  eyebrow: "Today's game",
  title: 'Play for Rewards points',
  points: 'points',
  saved: 'points saved',
  prizes: 'What a game can win',
  already: ': the prize is already yours, the game shows it.',
  play: 'Play',
  loading: 'Loading the game...',
  skip: 'Skip to my prize',
  won: (n: string) => `+${n} points`,
  added: 'Added to your points.',
  again: 'Play again',
  now: 'Play now',
  off: 'The games are off for now',
  tomorrow: 'Come back tomorrow',
  never: ' Points are never cash: they come off a rental charge only, from 500 points.'
};
export const GAME_TITLE: Record<string, string> = { wheel: 'Spin the wheel', scratch: 'Scratch the card', blackjack: 'Beat the dealer', cups: 'Find the ball', plinko: 'Drop the disc', pack: 'Rip the pack',
  coin: 'Flip the coin', dice: 'Roll the dice', slots: 'Pull the lever', drop: 'Turn the handle', mystery: 'Pick a box', pump: 'Fill the tank', jar: 'Guess the cookies' };

/** One line of a statement (the fields LineRow reads; features/owner/types.ts StatementLine). */
interface LineIn {
  line_type: string; description?: string; booking_number?: string; invoice_number?: string; from_vehicle_name?: string; starts_on?: string; ends_on?: string;
  rental_charge_cents?: number; mileage_overage_cents?: number; refunds_cents?: number; chargebacks_cents?: number; kickback_cents?: number; staff_commission_cents?: number;
  owner_revenue_cents?: number; turo_gross_cents?: number; turo_fees_cents?: number; fee_cents?: number; late_fee_cents?: number; amount_cents: number;
  owner_expense_cents?: number; booking_share_bps?: number | null; flat_arrangement_id?: string | null;
}
/** A statement line in words: its title (with the booking or invoice behind it) and the details under it. The web page and
 *  the app's screen both draw it from here. c: cents as money; day: a date as the page writes it. */
export function statementLine(l: LineIn, c: (v?: number) => string, day: (iso: string | null | undefined) => string): { title: string; detail: string[] } {
  const S = STATEMENT;
  const ref = l.booking_number ? S.ref.booking(l.booking_number) : l.invoice_number ? S.ref.invoice(l.invoice_number) : l.from_vehicle_name ? S.ref.from(l.from_vehicle_name) : '';
  const span = l.starts_on ? S.span(day(l.starts_on), day(l.ends_on)) : '';
  const share = l.booking_share_bps !== null && l.booking_share_bps !== undefined;
  const kick = (l.kickback_cents ?? 0) - (l.staff_commission_cents ?? 0);
  const detail = (l.line_type === 'rental' || l.line_type === 'turo_trip') && l.flat_arrangement_id
    // 0196: a rental on a flat monthly payment car stays with CarmaCars
    ? [span, S.flatKeeps]
    : l.line_type === 'rental'
    ? [span, S.rentalCharge(c(l.rental_charge_cents)), l.mileage_overage_cents ? S.mileage(c(l.mileage_overage_cents)) : '', l.refunds_cents ? S.refunds(c(-l.refunds_cents)) : '',
       l.chargebacks_cents ? S.chargebacks(c(-l.chargebacks_cents)) : '', kick ? S.kickback(c(-kick)) : '', l.staff_commission_cents ? S.staff(c(-l.staff_commission_cents)) : '',
       l.owner_expense_cents ? S.expenses(c(-l.owner_expense_cents)) : '', S.revenue(c(l.owner_revenue_cents)),
       share ? S.share((l.booking_share_bps! / 100).toFixed(l.booking_share_bps! % 100 ? 2 : 0)) : '',
       // 0156: each documented deduction with its reason, as the statement stores it
       l.owner_expense_cents || share ? (l.description ?? '').split('; ').slice(1).join('; ') : '']
    : l.line_type === 'turo_trip' ? [S.turoGross(c(l.turo_gross_cents)), S.turoFees(c(-(l.turo_fees_cents ?? 0)))]
    : l.line_type === 'referral_share' ? [l.description ?? '', S.onRevenue(c(l.rental_charge_cents), ((l.booking_share_bps ?? 0) / 100).toFixed(0))]
    : l.line_type === 'fees_deducted' ? [S.feesHst(c(l.fee_cents)), l.late_fee_cents ? S.lateFee(c(l.late_fee_cents)) : '']
    : [l.description ?? ''];
  return { title: `${STATEMENT_LINE[l.line_type] ?? l.line_type}${ref ? ` · ${ref}` : ''}`, detail: detail.filter(Boolean) };
}

// ---------------------------------------------------------------- Every fee (REQ-973, 6570): a shareholder's statement, booking by booking
export const FEE_BUCKETS: ReadonlyArray<readonly [string, string]> = [
  ['rental', 'Rental'], ['extension', 'Extensions'], ['extra_km', 'Extra km'], ['protection', 'Protection Plan'], ['young_driver', 'Young driver'],
  ['delivery', 'Delivery and pickup'], ['winter_tires', 'Winter tires'], ['extras', 'Extras'], ['late_return', 'Late return'], ['tolls_fines', 'Tolls and fines'],
  ['fuel', 'Fuel'], ['cleaning', 'Cleaning'], ['damage', 'Damage'], ['other', 'Other']
];
export const FEES = {
  title: 'Every fee, booking by booking',
  lead: 'What each renter was charged for every fee, what was paid and from where, and how it splits. Open a booking for its fees and payments.',
  pdfLead: 'What each renter was charged for every fee, what was paid and from where, and how it splits.',
  csv: 'Download CSV',
  pdf: 'Download PDF',
  none: 'No bookings on this statement.',
  booking: (n: string) => `Booking ${n}`,
  underWay: 'Under way',
  partial: (earned: number, days: number) => `${earned} of ${days} rental days on this statement`,
  carTotals: 'Car totals',
  allTotals: 'All cars',
  fees: 'Fees charged',
  payments: 'Payments',
  noPayments: 'No payment recorded yet.',
  refund: 'Refund',
  ref: (r: string) => `ref. ${r}`,
  fromDeposit: 'From the deposit',
  charged: 'Charged before tax',
  hst: 'HST',
  total: 'Total charged',
  paid: 'Paid',
  owing: 'Still owing',
  overpaid: 'Overpaid',
  revenue: 'Owner Revenue',
  keptBefore: 'Off before the owner share',
  share: (pct: string) => `CarmaCars share${pct ? ` (${pct}%)` : ''}`,
  ownerShare: 'Owner share',
  onStatement: 'On this statement',
  noSplit: 'Company car: no owner split'
};

/** REQ-1175: the one money page (owners, Admin, app): three numbers and one list. */
export const LEDGER = {
  earned: 'Earned this month',
  earnedFinal: 'Earned last month',
  billed: 'Billed, still open',
  receive: 'You receive next',
  // REQ-1007: the date stays, never only 'late'
  payout: (state: 'waiting' | 'late' | 'on' | 'expected' | 'date', d: string) =>
    state === 'waiting' ? 'Waiting on you: see the steps' : state === 'late' ? `${d}: due and being sent` : state === 'on' ? `On ${d}` : state === 'expected' ? `So far, expected ${d}` : 'Amount on your statement',
  left: (m: string) => `${m} left to pay`,
  older: (n: number) => `Older (${n})`,
  onStatement: 'On your statement',
  provisional: 'Provisional',
  open: (n: number) => (n === 1 ? '1 open invoice' : `${n} open invoices`),
  show: { all: 'All', earned: 'Earned', billed: 'Billed', paid: 'Paid out' },
  badge: { earned: 'ST', billed: 'INV', paid: 'PAY' },
  listLabel: 'Every statement, invoice and payout',
  empty: 'Nothing here yet.',
  purchase: ['We pay you for each rental', 'We agree your rate before each rental and pay it. There is no monthly statement, commission or fee.'],
  monthSoFar: 'This month so far',
  payNow: 'Pay',
  status: { paid: 'Paid', approved: 'Approved', merged: 'Merged', issued: 'Due', processing: 'Processing', failed: 'Failed', pending: 'Pending', pending_approval: 'Pending', scheduled: 'Scheduled', sent: 'Sent' } as Record<string, string>,
  payoutKind: { owner_statement: 'Monthly payout' } as Record<string, string>
};

/** REQ-1301: the line under a statement's title: when it is paid, that it waits on the owner, or that it is late on our side. */
export function statementLead(x: { paid: boolean; payout_date: string; waits: boolean; debit_day_text: string }, today: string, day: (iso: string) => string): string {
  if (x.paid || x.payout_date >= today) return STATEMENT.lead(day(x.payout_date), x.debit_day_text);
  return x.waits ? STATEMENT.leadReady : STATEMENT.leadLate;
}
