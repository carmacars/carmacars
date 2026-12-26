// The words of the investor portal's pages, read by the website's pages and the app's screens alike (REQ-844 APP+WEB
// rule: one copy, so a change shows in both). Imports only the pitch terms (investor-pitch.ts).

import { OPTION_ONE_START, OPTION_TWO_STATE, RAISE, dollars } from './investor-pitch.ts';

/** The portal's menu (r27 portals; r29 Updates; r50 Business documents). `when`: shown only for an investor, or while
 *  the deck is shared. Icons are the website's menu icons. */
export const INVESTOR_NAV = [
  { href: '/investor', label: 'Home', icon: 'home', exact: true },
  { href: '/investor/model', label: 'Live sheets', icon: 'chart', when: 'investor' },
  { href: '/investor/documents', label: 'Documents', icon: 'doc', also: ['/investor/statements', '/investor/sign'] },
  { href: '/investor/updates', label: 'Updates', icon: 'star' },
  { href: '/investor/deck', label: 'Investor deck', icon: 'play', when: 'deck' },
  { href: '/investor/profile', label: 'Account', icon: 'user' }
] as const;
export const INVESTOR_NAV_LABEL = 'Investor portal';

export const INVESTOR_DOC_TAB_LIST = [
  { key: 'statements', href: '/investor/documents', label: 'Statements' },
  { key: 'sign', href: '/investor/documents?tab=sign', label: 'Documents to sign' },
  { key: 'files', href: '/investor/documents?tab=files', label: 'Your files' },
  { key: 'library', href: '/investor/documents?tab=library', label: 'Business documents' }
] as const;

/** The "i" texts of the investor pages (features/info/text.ts spreads them in). */
export const INVESTOR_INFO = {
  returns_mode: 'Paid monthly: each month\'s return goes to your bank account on the 15th. Reinvested: it is added to your Invested Amount and earns a return from then on.',
  lockup_end: 'No return is earned during the lockup period. Your first Return Month starts on the Lockup End Date.',
  invested_amount: 'What is earning a return: your principal, plus returns reinvested, less amounts redeemed.',
  yearly_percentage: 'The return your agreement sets for a year, paid month by month on the amount at the start of each month.'
} as const;

// ---------------------------------------------------------------- Home (/investor)
export const HOME = {
  title: 'Your investments',
  frame: 'Investor portal',
  needsYou: 'Needs you now',
  toSign: (n: number) => (n === 1 ? 'A document to sign' : `${n} documents to sign`),
  toSignNote: 'Read it and sign on this screen.',
  toSignCta: 'Read and sign',
  redemption: (amount: string, day: string) => `Redemption notice: ${amount} on ${day}`,
  redemptionNote: (day: string) => `Notice of ${day}.`,
  redemptionCta: 'Your notices',
  held: (month: string, amount: string) => `Return on hold: ${month}, ${amount}`,
  heldCta: 'Statements',
  kicker: (agreement: string | null) => (agreement ? `Agreement ${agreement}` : 'Investor'),
  leadReinvest: 'Your Returns are reinvested each month.',
  leadPaid: 'Your Returns are paid monthly.',
  leadRecords: 'Every figure here is from your own statements.',
  leadNone: 'Your investment appears here once your agreement is signed and your funds have cleared.',
  invested: 'Invested Amount',
  reinvestedToDate: 'Reinvested to date',
  paidToDate: 'Returns paid to date',
  earnedInAll: (amount: string) => `${amount} earned in all`,
  firstAfterLockup: 'Your first Return Month follows the lockup',
  nextReturn: 'Next Return',
  nextPayment: 'Next payment',
  notSetYet: 'Not set yet',
  nextSub: (estimated: boolean, reinvest: boolean, day: string) => `${estimated ? 'Estimated, ' : ''}${reinvest ? 'added on' : 'paid on'} ${day}`,
  chartEyebrow: 'Your account, month by month',
  chartTitle: 'Your Invested Amount and Returns to date, by month',
  chartInvested: 'Invested Amount',
  chartReturns: 'Returns to date',
  chartProjected: 'Returns, projected',
  investmentKicker: (additional: boolean, day: string) => `${additional ? 'Additional investment' : 'Investment'} since ${day}`,
  lockupRing: (pct: number, day: string) => `Lockup period: ${pct}% done, ends ${day}`,
  lockupSub: 'lockup',
  earningRing: 'Earning a Return each month',
  earningSub: 'earning',
  yearlyPercentage: 'Yearly Percentage',
  returns: 'Returns',
  reinvested: 'Reinvested',
  paidMonthly: 'Paid monthly',
  nextPaymentDate: 'Next Payment Date',
  more: 'Principal, dates and amounts to date',
  principal: 'Principal',
  redeemedToDate: 'Redeemed to date',
  investmentDate: 'Investment Date',
  lockupEndDate: 'Lockup End Date',
  lockupNoReturn: '. No return is earned for the lockup period.',
  latest: 'Latest statement',
  statementFor: (month: string) => `Statement for ${month}`,
  open: 'Open',
  firstStatement: (day: string | null) => `Your first Return Month starts on ${day ?? 'the Lockup End Date'}. Statements will appear here.`,
  everyStatement: 'Every statement and the yearly downloads',
  returnSchedule: 'Return schedule',
  paymentSchedule: 'Payment schedule',
  estimated: 'Estimated',
  scheduleCaption: 'Estimated amounts use your Invested Amount and Yearly Percentage today, as your agreement computes a Return; your statement for each month is the record.',
  toSheets: 'Your full 36-month schedule, the calculators and the Excel download',
  blended: 'Blended payments',
  deckEyebrow: 'For investors',
  deckTitle: 'The CarmaCars investor deck',
  deckOption1: 'Option 1: fixed, paid monthly after 6 months',
  deckOption2: 'Option 2: profit share (not open yet)',
  deckRange: (low: number, high: number) => `${low} to ${high}%`,
  deckNotice: 'Offered only to eligible investors under a prospectus exemption. Final terms are set in the signed agreement.',
  deckLead: 'The model, the demand, what one car earns, and the ask, in eight slides.',
  deckOpen: 'Open the deck',
  notices: 'Your notices',
  notice: (day: string, title: string, done: boolean) => `${day}: ${title} (${done ? 'recorded' : 'received'})`,
  footer: 'This area shows your records under your Investment Agreement. It is not an offer or a solicitation.',
  loadFailed: 'Your investments could not be loaded.'
} as const;

/** A statement's state in a list (the home page's latest statement). */
export const statementState = (s: { status: string; disposition?: string }) =>
  s.status === 'paid' ? 'Paid' : s.status === 'reinvested' || s.disposition === 'reinvest' ? 'Reinvested' : s.status === 'held' ? 'On hold' : 'To be paid';

export const BLENDED = {
  /** before the payment, which the page shows in bold, and after it */
  lineHead: (principal: string, day: string, pct: number, months: number) => `${principal} from ${day} at ${pct}% a year, repaid in ${months} blended monthly payments of about `,
  lineTail: ': each pays the interest on the balance and the rest of the principal.',
  head: ['Payment', 'Due', 'Payment', 'Interest', 'Principal', 'Balance after']
} as const;

// ---------------------------------------------------------------- Documents (/investor/documents)
export const DOCS = {
  title: 'Documents',
  description: 'Your statements, documents to sign, files and the CarmaCars business documents.',
  statementsPurpose: 'Your Return each month, paid or reinvested. Open a month for its statement, or download a year.',
  statementsEmptyTitle: 'No statements yet',
  statementsEmptyBody: 'Your first statement appears after your first Return Month, which starts when the lockup ends.',
  colMonth: 'Return Month',
  colInvested: 'Invested Amount',
  colDays: 'Days',
  colReturn: 'Return',
  colDisposition: 'Paid or reinvested',
  colPaymentDate: 'Payment Date',
  colStatus: 'Status',
  daysOf: (a: number, b: number) => `${a} of ${b}`,
  pdf: 'PDF',
  pdfFor: (month: string) => `PDF for ${month}`,
  downloadYear: 'Download a year',
  yearZip: (y: string) => `All ${y} statements (ZIP)`,
  yearCsv: (y: string) => `${y} summary table (CSV)`,
  yearly: 'Yearly summaries',
  yearlyPdf: (title: string) => `${title} (PDF)`,
  filesEmptyTitle: 'No files yet',
  filesEmptyBody: 'Your signed Investment Agreement and its schedules appear here once they are signed.',
  filesLabel: 'Your files',
  libraryEmptyTitle: 'No business documents yet',
  libraryEmptyBody: 'The business plan, the financial forecast and the decks appear here as soon as CarmaCars shares them. We email you when one is added or updated.',
  libraryNote: 'These documents are private to CarmaCars investors. Each link works for a few minutes; open it again from here any time. They are not an offer or a solicitation.',
  badgePdf: 'PDF',
  badgeDeck: 'DECK',
  loadFailed: 'Your documents could not be loaded.'
} as const;

/** The kind of an investor's file, in words (Documents > Your files). */
export const FILE_KIND: Record<string, string> = { investment_agreement: 'Investment Agreement', investment_schedule_a: 'Schedule A', investment_schedule_c: 'Schedule C, risk acknowledgment', investment_schedule_d: 'Schedule D', investor_statement: 'Statement', securities_form: 'Securities form', notice: 'Notice' };
export const fileKindWords = (k: string) => FILE_KIND[k] ?? k.replace(/_/g, ' ');

// ---------------------------------------------------------------- One statement (/investor/statements/[id])
export const STATEMENT = {
  title: (month: string) => `Statement for ${month}`,
  pdf: 'Download PDF',
  investor: 'Investor',
  agreement: 'Agreement',
  opening: 'Invested Amount at the start of the month',
  yearly: 'Yearly Percentage',
  days: 'Days earning',
  ret: 'Return for the month',
  tax: 'Tax withheld',
  reinvested: 'Reinvested',
  paid: 'Paid',
  reinvestedOn: (day: string) => `Reinvested on ${day}`,
  paidTo: (last4: string, day: string) => `Paid to your account ending ${last4} on ${day}`,
  toBePaid: (day: string) => `To be paid on ${day}`,
  closing: 'Invested Amount at the end of the month',
  footer: 'This statement is given under section 3.6 of your Investment Agreement. The Company gives no tax advice.',
  notFound: 'This statement was not found.'
} as const;

// ---------------------------------------------------------------- Account (/investor/profile)
export const PROFILE = {
  title: 'Account',
  purpose: 'Profile and notices: your contact details, how returns are handled, notices you send us, and your sign-in.',
  contact: 'Contact details',
  name: 'Name',
  email: 'Email',
  phone: 'Phone',
  address: 'Address',
  bank: 'Bank account',
  bankEnding: (last4: string | null) => (last4 ? `ending ${last4}` : 'none on file'), none: 'none on file',
  askUs: 'To update the rest of these, ask us; we confirm by phone.',
  filesAt: 'Your agreement, schedules and statements are under',
  filesLink: 'Documents',
  twoStep: 'Two-step sign-in',
  twoStepOn: 'On: you sign in with your password and a code from your authenticator app.',
  twoStepOff: 'Add an authenticator app for a second step at sign-in. We recommend it for your investment records.',
  twoStepSetup: 'Set up two-step sign-in',
  loadFailed: 'Your account could not be loaded.'
} as const;

/** The notices an investor may send (07-investor.md section 2; features/investor/Requests.tsx). */
export const REQUESTS = {
  electionTitle: 'How returns are handled',
  electionNote: (effective: string) => `A change applies from the first Return Month that starts at least 10 days after CarmaCars receives it: sent today, from ${effective}.`,
  paid: 'Paid monthly',
  reinvested: 'Reinvested',
  send: 'Send the notice',
  bankTitle: 'Bank account',
  bankNote: 'We call you at the number on file to take the new details. A change applies 10 days after notice.',
  bankAsk: 'Ask to change the bank account',
  transferTitle: 'Transfer request',
  transferNote: 'A transfer needs CarmaCars\' written consent.',
  investment: 'Investment',
  investmentLabel: (amount: string, day: string) => `${amount} from ${day}`,
  to: 'To (full name)',
  note: 'Note',
  transferSend: 'Send the request',
  transferWhy: 'Enter who it goes to first',
  received: 'Received. CarmaCars will confirm in writing.'
} as const;

// ---------------------------------------------------------------- Deck (/investor/deck)
export const DECK_PAGE = {
  title: 'CarmaCars investor deck',
  closedTitle: 'The investor deck is not available yet',
  closedBody: 'We will let you know when it is ready. Your investments and statements are on',
  closedLink: 'Investments',
  slideOf: (n: number, total: number) => `${n} / ${total}`,
  previous: 'Previous slide',
  next: 'Next slide',
  perDay: 'average earned per rented day (October actual)',
  perCar: (days: number) => `rental revenue per car in an example of ${days} rented days`,
  multiplier: (mult: string) => `CarmaCars' figure: a ${mult} multiplier on the money we invest in the fleet`,
  us: 'CarmaCars',
  funds: 'Use of funds',
  option1: (low: number, high: number) => `Option 1: ${low} to ${high}% a year`,
  option1Text: (lo: string, hi: string, amount: string) => `Fixed, simple interest. Minimum ${dollars(RAISE.option1.minimum)}. ${OPTION_ONE_START} Then paid monthly: ${lo} to ${hi} a month on ${amount}.`,
  option2: (low: number, high: number) => `Option 2: ${low} to ${high}% profit share`,
  option2Text: `From the cars this money puts on the road. ${OPTION_TWO_STATE}`,
  live: 'Live today',
  building: 'Being built',
  buildingNote: 'Plans, not promises: timing and scope may change.',
  searchFollows: 'Google clicks and impressions, week by week, follow the slides.',
  video: 'Watch the deck',
  videoLabel: 'CarmaCars investor deck video'
} as const;

export const TRACTION = {
  portalTitle: 'How the business is growing',
  deckTitle: 'Traction',
  soFar: (v: string) => `So far this month: ${v}`
} as const;

export const SEARCH = {
  title: 'Search traction',
  clicks: 'Google clicks, last 28 days',
  impressions: 'Impressions, last 28 days',
  indexed: 'Pages indexed by Google',
  estimate: 'estimate from a sample',
  console: (day: string) => `Search Console, ${day}`,
  trend: (n: number, from: string, to: string) => `Weekly impressions over ${n} weeks, from ${from} to ${to}`
} as const;

// ---------------------------------------------------------------- Live sheets (/investor/model)
export const MODEL_TABS = [['mine', 'My investment'], ['calculator', 'Calculator'], ['how', 'How it works'], ['car', 'Fund a car']] as const;
export const MODEL = {
  title: 'Your investment sheets',
  eyebrow: 'Live sheets',
  lead: 'Live from your records: when a payment is recorded, this page shows it on your next visit. Download the same sheets any time.',
  excel: 'Download as Excel',
  pdf: 'Download as PDF',
  emptyTitle: 'Your investment appears here once your funds have cleared',
  emptyBody: 'Until then, try your own numbers on the',
  emptyLink: 'Calculator',
  invested: 'Invested Amount',
  paidIn: (amount: string) => `${amount} paid in`,
  start: 'Start date',
  startSub: 'Investment Date',
  notSet: 'Not set',
  yearly: 'Yearly Percentage',
  yearlySub: 'From your agreement',
  lockupEnds: 'Lockup ends',
  lockupWaiting: 'No return accrues until then',
  earning: 'Earning every month',
  payouts: 'Payouts made',
  payments: (n: number) => (n === 1 ? '1 payment' : `${n} payments`),
  reinvestedAlso: (amount: string) => `, ${amount} reinvested`,
  nextReturn: 'Next Return',
  nextPayout: 'Next payout',
  notYet: 'Not yet',
  nextSub: (estimated: boolean, reinvest: boolean, day: string) => `${estimated ? 'Estimated, ' : ''}${reinvest ? 'added' : 'paid'} ${day}`,
  afterLockup: 'After your lockup',
  schedule: (n: number) => `Your schedule, ${n} months`,
  scheduleLead: 'Your statements as recorded, then the months ahead as your agreement computes them.',
  monthsAhead: 'The months ahead',
  paidMonthly: 'Paid monthly',
  reinvested: 'Reinvested',
  comparing: (reinvest: boolean, election: 'pay' | 'reinvest') => `Showing your Returns ${reinvest ? 'reinvested' : 'paid monthly'} from here on, for comparison. Your current choice is ${election === 'reinvest' ? 'reinvested' : 'paid monthly'}; to change it, use`,
  comparingLink: 'Profile and notices',
  colMonth: 'Return Month',
  colPaidOn: (reinvest: boolean) => (reinvest ? 'Paid or added on' : 'Paid on'),
  colOpening: 'Invested at start',
  colReturn: 'Return',
  colStatus: 'Status',
  projectedReinvested: 'Projected, reinvested',
  aheadTotal: 'Months ahead, projected',
  aheadTo: (reinvest: boolean) => (reinvest ? 'Reinvested' : 'Paid to you'),
  projectedNote: 'Projected rows use your Invested Amount and Yearly Percentage today. Your monthly statement is the record: see',
  projectedLink: 'Statements',
  multiplierWhat: 'multiplier on money invested in the fleet',
  multiplierNote: (internal: string) => `CarmaCars' figure. ${internal} Not a forecast and not a promise of any return.`,
  terms: 'The terms in plain words',
  examples: (low: number, high: number) => `Option 1 examples, ${low} to ${high}% a year`,
  exAmount: 'Amount invested',
  exMonthly: (pct: number) => `Monthly at ${pct}%`,
  exYearly: (pct: number) => `Yearly at ${pct}%`,
  examplesNote: (offer: string) => `Simple interest, paid monthly. ${OPTION_ONE_START} A yearly figure is a full year after that. For information only and not an offer by itself: ${offer}. Like any investment, it carries risk.`,
  footer: 'This page shows your own records and the investment terms. It is not an offer or a solicitation.',
  loadFailed: 'Your sheets could not be loaded.'
} as const;
/** A row's state on My investment: its words. */
export const MINE_STATE: Record<string, string> = { paid: 'Paid', to_be_paid: 'To be paid', held: 'On hold', reinvested: 'Reinvested', projected: 'Projected' };

export const CALC = {
  inputs: 'Your inputs',
  amount: 'Amount invested ($)',
  below: (min: string) => `Below the ${min} minimum.`,
  minimum: (min: string) => `Minimum ${min}.`,
  start: 'Start date (funds received)',
  rate: 'Annual return (%)',
  rateNote: 'Set in each investor\'s own agreement.',
  mode: 'Your returns',
  paid: 'Paid monthly',
  reinvest: 'Reinvested',
  lockupNote: (months: number) => `No return accrues for the ${months}-month lockup. After it, each month earns one twelfth of the yearly return on the balance; reinvested, it is added to the balance and earns from the next month.`,
  monthly: 'Monthly payout to you',
  monthlySub: (reinvest: boolean, lockup: number) => (reinvest ? 'Reinvested, so nothing paid out' : `from month ${lockup + 1}`),
  lockupEnds: 'Lockup ends',
  firstPayment: (day: string) => `First payment ${day}`,
  paid36: 'Paid to you by month 36',
  paid24: (amount: string) => `${amount} by month 24`,
  value36: 'Value at month 36',
  multiple: (x: string) => `${x}x the amount invested`,
  schedule: 'Payout schedule, 36 months',
  marked: 'Months 24 and 36 highlighted',
  cols: ['Month', 'Payment date', 'Phase', 'Balance at start', 'Return earned', 'Paid to you', 'Cumulative paid', 'Balance at end'],
  note: 'Illustration only. Payment dates are shown one calendar month apart from the start date; your agreement sets the actual payment day. The signed investment agreement governs.',
  invalid: 'Enter an amount, a start date and a yearly percentage between 0 and 100.'
} as const;

export const CAR_FIELDS = [
  { k: 'name', label: 'Car (make, model, year)', unit: 'text' },
  { k: 'price', label: 'Purchase price ($)', unit: '$' },
  { k: 'dailyRate', label: 'Daily rate charged to renters ($)', unit: '$' },
  { k: 'daysPerMonth', label: 'Rented days per month (your estimate)', unit: 'days', hint: 'You are not paid for downtime.' },
  { k: 'ownerShare', label: 'Your share of rental revenue (%)', unit: '%', hint: 'Your owner agreement sets your actual share.' },
  { k: 'commissions', label: 'Booking commissions before the split (%)', unit: '%' },
  { k: 'insuranceFee', label: 'Monthly insurance fee ($)', unit: '$', hint: 'Per your agreement.' },
  { k: 'trackerFee', label: 'Monthly tracker fee ($)', unit: '$', hint: 'Per your agreement.' },
  { k: 'depreciation', label: 'Depreciation per year (%)', unit: '%', hint: 'Used cars typically lose about 10% to 20% a year.' }
] as const;

export const FUND_CAR = {
  yourCars: 'Your cars',
  carToEdit: 'Car to edit',
  car: (n: number) => `Car ${n}`,
  add: 'Add a car',
  remove: (n: number) => `Remove car ${n}`,
  monthly: 'Your monthly payout',
  together: (n: number) => `${n} cars together`,
  paidOn10th: 'Paid on the 10th for last month',
  yearly: 'Yearly payout',
  afterDep: (amount: string) => `${amount} after depreciation`,
  roi: 'ROI per year',
  roiSub: 'Net after depreciation over the price',
  payback: 'Payback',
  paybackMonths: (m: string) => `${m} months`,
  paybackSub: 'On cash payouts',
  na: 'n/a',
  byMonth: 'Month by month',
  line: 'Line',
  allCars: 'All cars',
  lines: ['Rental revenue', 'Less: booking commissions', 'Less: CarmaCars share', 'Your share of rental revenue', 'Less: insurance fee', 'Less: tracker fee',
    'Your monthly payout (cash)', 'Less: depreciation (not cash)', 'Your monthly net after depreciation', 'Yearly payout (cash)', 'Yearly net after depreciation',
    'ROI per year (net / price)', 'Cash yield per year (payout / price)', 'Payback on cash payouts (months)', 'Upfront at signing: first and last month fees'],
  /** the lines shown in bold */
  strong: [3, 6, 8, 9, 11],
  schedule: 'Payout schedule, 12 months',
  cols: ['Revenue month', 'Paid on', 'Payout', 'Cumulative'],
  note: (illustration: string) => `Illustration only, from your own inputs: ${illustration} Owners are paid monthly on the 10th for the previous month's rentals, only for days the car is rented. Your signed owner agreement sets your actual share and fees; owners sign owner agreements, not investment agreements.`
} as const;

// ---------------------------------------------------------------- Updates (/investor/updates)
export const UPDATES = {
  title: 'Updates',
  lead: 'Every release of the CarmaCars platform since the first build, newest first, and what each one added.',
  preview: 'Admin preview: investors see this page in their portal.',
  search: 'Search',
  searchHint: 'For example: deposit, owners, app',
  area: 'Area',
  everyArea: 'Every area',
  count: (releases: number, items: number) => `${releases} release${releases === 1 ? '' : 's'}, ${items} item${items === 1 ? '' : 's'}`,
  live: (day: string) => `Live ${day}`,
  /** the button under the releases shown first (REQ-1302) */
  added: (n: number) => `What it added (${n})`,
  older: (n: number) => `Show ${n} older release${n === 1 ? '' : 's'}`,
  none: 'Nothing matches. Try another word or every area.',
  loadFailed: 'The updates could not be loaded.'
} as const;

export const WHATS_NEW = {
  title: 'What\'s new at CarmaCars',
  lead: 'What each release of the CarmaCars platform added, in plain words, newest first.',
  /** a dated update (u20261214) has its day beside it, not a number */
  release: (r: string) => (/^u\d{8}/.test(r) ? 'Update' : `Release ${r.replace(/^r/, '')}`),
  all: 'Every update',
  older: 'Earlier releases'
} as const;

// ---------------------------------------------------------------- Documents to sign (/investor/sign, features/manual/SignPages.tsx)
export const SIGN = {
  title: 'Documents to sign',
  leadOpen: (n: number) => `Everything is filled in from your record. Check your details below, then sign ${n > 1 ? 'once for all of them' : 'it'} in the Sign box. You do not need to type anything in the details. It takes about a minute.`,
  leadNone: 'Nothing is waiting for your signature.',
  checkNext: 'All correct? Sign in the Sign box below. Something wrong? Tap Fix, or call us before you sign.',
  checkNextOne: 'All correct? Sign below. Something wrong? Tap Fix, or call us before you sign.',
  documents: (n: number) => `The documents (${n})`,
  readPdf: 'Read the PDF',
  questions: 'Questions before you sign? Reply to the email it came with, or call us.',
  sign: 'Sign',
  signAll: (n: number) => `Sign all ${n}`,
  readOnly: 'Read only.',
  signed: 'Signed',
  signedHow: (paper: boolean, day: string) => `Signed ${paper ? 'on paper' : 'here'} on ${day}`,
  countersign: 'Awaiting countersignature by CarmaCars',
  scan: 'Scan',
  signedCopy: 'Signed copy',
  nothingSigned: 'Nothing signed yet.',
  paperNote: 'signed on paper',
  back: 'Documents to sign',
  agreement: (n: string) => `Agreement ${n}`,
  oneNext: 'Check your details below, then sign at the bottom of the page. You do not need to type anything in the details.',
  oneSigned: (paper: boolean, day: string | null) => `Signed ${paper ? 'on paper' : 'here'}${day ? ` on ${day}` : ''}.`,
  openSigned: 'Open the signed copy',
  withdrawn: 'This document was withdrawn. Nothing to sign.',
  read: 'Read the document',
  openPdf: 'Open the PDF',
  opensNew: 'It opens in a new tab. Questions before you sign? Reply to the email it came with, or call us.',
  schedule_c: 'I have read the risk acknowledgment in Schedule C and I initial each statement in it.',
  consent: (n: number) => `By pressing Sign you sign ${n > 1 ? `these ${n} documents` : 'this document'} electronically, with the same effect as signing on paper. We record the time, your IP address and device with your signature.`,
  // the package form (features/signing/PackageSignForm.tsx)
  oneForAll: (n: number, titles: string) => `One signature for these ${n} documents: ${titles}.`,
  adviceLegend: 'Independent legal advice (Schedule C)',
  adviceObtained: 'I got independent legal advice before signing.',
  adviceDeclined: 'I was told I could get independent legal advice and chose not to.',
  adviceMissing: 'Say whether you got independent legal advice.',
  adviser: 'Your lawyer\'s name (optional)',
  signing: 'Signing',
  done: 'Signed. Your signed copies are in your documents.',
  stepsLeft: 'Finish the signing steps above first',
  // the signing steps (features/signing/EsignFlow.tsx)
  preparing: 'Preparing your signature…',
  codeOptional: 'Verify by code (optional)',
  confirmTitle: (optional: boolean) => `Confirm it is you${optional ? ' (optional)' : ''}`,
  confirmed: 'Confirmed',
  codeLead: (first: string) => `We send a 6-digit code to ${first}'s phone or email on file. It shows the signature is yours.`,
  noChannel: (name: string) => `No mobile number or email is on file for ${name}. Ask CarmaCars to add one.`,
  channel: (sms: boolean, to: string) => `${sms ? 'Text' : 'Email'} to ${to}`,
  noMobile: 'No mobile number on file: the code goes by email.',
  sendCode: 'Send the code',
  newCode: 'Send a new code',
  codeSentTo: (to: string) => `Code sent to ${to}`,
  confirm: 'Confirm',
  testCode: (c: string) => `Test code (local only): ${c}`,
  readTitle: 'Read',
  haveRead: (what: string) => `I have read ${what}.`,
  docsLabel: (n: number) => (n > 1 ? `these ${n} documents` : 'the document'),
  initialsTitle: 'Initial the key terms',
  initialsOf: (done: number, total: number) => `${done} of ${total}`,
  initialled: 'Initialled',
  clear: 'Clear',
  initialsBox: (title: string) => `Initials box for ${title}: draw your initials`,
  saveInitials: 'Save initials',
  reuseInitials: 'Tap to initial here',
  drawOther: 'Draw different initials',
  consentTitle: 'Consent',
  signTitle: 'Sign',
  fullName: 'Your full name, as on your ID',
  nameSaved: 'Name saved.',
  sigBox: 'Draw your signature',
  checking: 'Saving your signature.',
  retry: 'Save my signature again',
  nameDiffers: (name: string) => `This is not quite the name on your booking (${name}). You can still sign: we check it and may ask you to confirm.`,
  slow: 'That step did not save: the connection dropped or the site is slow. Try again.',
  footer: 'Your electronic signature and initials are binding. We record the time, IP address and device of each step, and the place (from your device if you allow it, otherwise from your internet address), in a certificate attached to your signed copy. Your drawn signature is compared with the signature on your ID.'
} as const;

// ---------------------------------------------------------------- the guide, no access, the public investors page
export const GUIDE = {
  title: 'Investor guide',
  kicker: 'User guide',
  pdf: 'Download PDF',
  contents: 'Contents',
  chapter: (n: number) => `Chapter ${n}`,
  start: 'Before you begin',
  reference: 'Keep this page handy',
  signInAt: 'Sign in at',
  landsOn: (where: string) => `You land on ${where}.`,
  empty: 'This guide is being written.',
  emptyAsk: (email: string, phone: string | null) => `Questions in the meantime: ${email}${phone ? ` or ${phone}` : ''}.`,
  talk: 'Talk to us',
  talkNote: 'Tell us your name, the booking or car, and what you see on the screen.',
  loadFailed: 'The guide could not be loaded.'
} as const;

export const NO_ACCESS = {
  title: 'No investments for this account',
  text: 'This area holds statements for existing investors, invited by CarmaCars.',
  signIn: 'Sign in to continue.',
  signedInAs: 'You are signed in as',
  yourPortals: 'Your portals'
} as const;

export const INVESTORS_PAGE = {
  side: 'Investor sign in',
  sideText: (brand: string | undefined) => `For people who already invest with ${brand}.`,
  title: 'Sign in to the investor portal',
  lead: (brand: string | undefined) => `Investor information is available to signed-in investors only. Nothing about investing with ${brand} is published on this site.`,
  ask: 'Existing investors with a question can email'
} as const;
