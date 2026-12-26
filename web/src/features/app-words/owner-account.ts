// The words of this area's pages, read by the website's page and the app's screen alike (REQ-844 APP+WEB rule: one
// copy, so a change shows in both). No imports.
// Area: the owner's Account page (Profile and Notifications tabs, and the cards every profile shares), the owner guide
// and Review your details.

// ---------------------------------------------------------------- Account (app/owner/account)
export const ACCOUNT = {
  title: 'Account',
  description: 'Your owner details, banking and notifications.',
  purposeProfile: 'Your contact details and the details your agreements and registry forms use.',
  purposeBanking: 'Where we pay you, and how your fees are paid.',
  purposeNotifications: 'Messages about your vehicles, invoices and payouts. Statement and billing emails are always sent; choose the rest below, by push, email and text.'
} as const;

/** Account > Profile: the contact form and On your agreements (ProfileTab, OwnerProfileForm). */
export const OWNER_PROFILE = {
  contactTitle: 'Contact details',
  email: 'Email',
  phone: 'Phone',
  hst: 'HST number (optional)',
  hstPlaceholder: '123456789RT0001',
  saved: 'Saved.',
  save: 'Save',
  saving: 'Saving',
  legalTitle: 'On your agreements',
  legalName: 'Legal name',
  enrolledAs: 'Enrolled as',
  corporation: 'Corporation',
  officer: 'Signing officer',
  aCorporation: 'A corporation',
  anIndividual: 'An individual',
  corpNo: (name: string, no: string | null) => `${name}${no ? `, no. ${no}` : ''}`,
  officerLine: (name: string, title: string | null) => `${name}, ${title ?? ''}`,
  legalNote: 'A change of corporation changes your agreements: call or message us and we prepare them again. For a change of your own name, use Request a name change above.',
  missing: (list: string[]) => `Still needed for your agreements and registry forms: ${list.join(', ')}.`,
  missingOnce: 'Check it before you save: once it is on file, only CarmaCars can change it.'
} as const;

/** REQ-1456: the missing details an owner may add on the profile, by the name the database gives them (app.owner_missing_fields).
 *  The others in that list are the contact form's own boxes. */
export type MissingDetail = 'licence_number' | 'date_of_birth' | 'corporation_name' | 'corporation_number' | 'signing_officer_name' | 'signing_officer_title';
export const MISSING_DETAILS: Record<string, MissingDetail> = {
  "Driver's licence number": 'licence_number', 'Date of birth': 'date_of_birth', 'Corporation name': 'corporation_name', 'Corporation number': 'corporation_number',
  'Signing officer name': 'signing_officer_name', 'Signing officer title': 'signing_officer_title'
};

/** The address lines with their lookup (features/forms/AddressFields). */
export const ADDRESS = {
  lookup: 'Find the address',
  lookupPlaceholder: 'Start typing the street address',
  lookupHint: 'Start typing and choose it: the lines below fill in. Check them, or type them yourself.',
  lookupHintFields: 'Start typing and choose it: the address fields fill in. Check them.',
  street: 'Street address',
  unit: 'Apartment or unit',
  optional: ' (optional)',
  city: 'City',
  province: 'Province',
  postal: 'Postal code',
  country: 'Country'
} as const;

/** Your name and password (features/portal/SelfProfile). */
export const SELF_PROFILE = {
  title: 'Your name and password',
  display: 'Display name',
  displayHint: 'How you are greeted in your portal. Not used on agreements.',
  saveDisplay: 'Save my display name',
  saving: 'Saving',
  displaySaved: (name: string) => (name ? `Saved. You are greeted as ${name}.` : 'Saved. Your name is used as it is on file.'),
  legal: 'Legal name',
  pending: (name: string) => `Name change waiting for an Admin: ${name}.`,
  byAdmin: 'The name on your signed agreements is changed by an Admin.',
  ask: 'Request a name change',
  name: 'Full legal name',
  nameHint: 'As it should appear on your agreements.',
  why: 'Why',
  whyHint: 'For example a marriage, a legal change or a typo.',
  send: 'Send the request',
  sending: 'Sending',
  nameFirst: 'Enter the name first',
  cancel: 'Cancel',
  sent: 'Sent. An Admin reviews it and your name changes on your agreements once approved.',
  password: 'Change my password'
} as const;

/** Sign-in (features/portal/SignInSettings) and Change my email (features/portal/ChangeEmail). */
export const SIGN_IN = {
  title: 'Sign-in',
  email: 'Email',
  phone: 'Phone',
  notConfirmed: ' (not confirmed yet: open the link we emailed)',
  noneYet: 'None yet',
  verified: 'Verified',
  contactOnly: ' (contact number, not verified)',
  notAdded: 'Not added',
  change: 'Change my phone number',
  add: 'Add and verify my phone number',
  hintUs: 'Canadian and US mobile numbers. We text you a 6-digit code.',
  hintCa: 'Canadian mobile numbers. We text you a 6-digit code.',
  mobile: 'Mobile number',
  textMe: 'Text me a code',
  sendingCode: 'Sending',
  cancel: 'Cancel',
  sentTo: 'We texted a 6-digit code to',
  code: '6-digit code',
  codeHint: 'From the text we just sent. It works for 5 minutes.',
  verify: 'Verify',
  checking: 'Checking',
  another: 'Use another number',
  noText: 'No text yet? Texts can take a minute. Check the number above is your mobile.',
  resend: 'Resend the code',
  resendIn: (s: number) => `Resend the code (${s}s)`,
  waitCountdown: 'Wait for the countdown to end',
  keep: 'Save it without a code',
  keepNote: 'Saved without a code, the number is your contact number: calls from the site ring it, but you cannot sign in with it until it is verified.',
  enterCode: 'Enter the 6 digits from the text.',
  newCode: (d: string) => `A new code is on its way to ${d}. Use the newest text.`,
  kept: (d: string) => `${d} is saved as your contact number (not verified): calls from the site ring it. To sign in with it, verify it later with a code.`,
  isVerified: (d: string) => `${d} is verified. You can sign in with it.`,
  contactLabel: 'Number outside Canada, or the code never arrives? Save it as your contact number',
  contactHintOnFile: (p: string) => `On file: ${p} (not verified). Include the country code, for example +63 917 123 4567. No code is texted.`,
  contactHint: 'Include the country code, for example +63 917 123 4567. No code is texted; it is used to reach you, not to sign in.',
  contactPlaceholder: '+63 917 123 4567',
  contactSave: 'Save my contact number',
  contactSaved: (d: string) => `${d} is saved as your contact number.`,
  emailHint: 'For receipts and messages. Needed before your first payment.',
  emailSave: 'Save my email',
  emailSaved: (e: string) => `Saved. We emailed ${e} a link to confirm it.`,
  signInWith: 'Sign in with',
  withPhone: 'My phone number (a code by text)',
  withEmail: 'My email and password',
  prefHintBoth: 'Both keep working; this is the one the sign-in page opens on.',
  prefHintVerify: 'Verify a phone number to sign in with a texted code.',
  nowPhone: 'You sign in with your phone number. The sign-in page opens on it.',
  nowEmail: 'You sign in with your email and password.',
  // Change my email
  changeEmail: 'Change my email',
  newEmail: 'New email',
  newEmailHint: 'We send a link to confirm it to this address and tell your current one. Nothing changes until the link is opened.',
  sendLink: 'Send the link',
  emailFirst: 'Enter the email address first',
  oldAddress: 'your old address',
  linkSent: (to: string, old: string) => `We emailed ${to} a link to confirm it, and told ${old}. You keep signing in with ${old} until the link is opened.`,
  emailChanged: 'Your email is changed. Sign in with the new address from now on.',
  emailWaiting: 'One link is confirmed. Open the link sent to the other address too, and the change is made.'
} as const;

/** Messages: how we reach you (features/portal/NotifyChannel). */
export const REACH = {
  title: 'Messages',
  legend: 'How should we reach you?',
  stop: 'Reply STOP to any text to stop them.',
  saved: (now: string) => `Saved. ${now}`
} as const;

/** The cards beside them on the phone: the app's own settings screens. */
export const PHONE_CARDS = {
  alerts: 'Phone alerts',
  location: 'Location on the live map',
  lock: 'App lock',
  lockHint: 'Face ID, fingerprint or your passcode opens CarmaCars after 5 minutes away.',
  lockNotChanged: 'The app lock was not changed.',
  delete: 'Delete my account'
} as const;

// ---------------------------------------------------------------- Account > Notifications
/** The messages and Offers and news (features/portal/Notices, app/account/profile/NotificationsTab). */
export const NOTICES = {
  title: 'Messages',
  emptyTitle: 'No notifications yet.',
  emptyBody: 'Offers, payments and pickup details appear here and by email.',
  markAll: 'Mark all as read',
  open: 'Open',
  markOne: 'Mark as read',
  unread: ' (unread)',
  older: (n: number) => `Show ${n} older`,
  offersTitle: 'Offers and news',
  marketing: 'CarmaCars offers and news by email.',
  always: 'Booking, payment and safety messages are always sent.'
} as const;

/** Notification preferences (features/notifications/NotifyPanel and NotificationPrefs). */
export const PREFS = {
  title: 'Notification preferences',
  failedTitle: 'Your notification preferences did not load.',
  failedBody: 'Reload the page. Nothing was changed.',
  saved: 'Saved.',
  notSaved: 'Not saved. Check your connection and try again.',
  allOffDone: 'Every optional notification is off.',
  allOnDone: 'Your own choices are back on.',
  howOften: 'How often',
  alwaysAtOnce: 'The kinds marked Always on come at once, whatever you choose.',
  quiet: 'Quiet hours',
  from: 'From',
  until: 'Until',
  quietOn: (from: string, until: string) => `Optional phone alerts and texts wait from ${from} until ${until}, Toronto time.`,
  quietOff: 'Optional phone alerts and texts wait until morning while quiet hours are on.',
  allOff: 'Turn every optional notification off',
  allOffHint: 'You still see them in your portal. The kinds marked Always on still reach you.',
  soon: 'Starts when your tracker is installed. Your choice is kept.',
  alwaysOn: 'Always on',
  none: 'n/a',
  nothingTitle: 'Nothing optional here.',
  nothingBody: 'Everything this account gets is listed below and is always sent.',
  lockedNote: (what: string) => `These are about your security, your agreements, your money${what}. They cannot be switched off.`,
  lockedRenter: ' and your booking',
  lockedStaff: ' and the work assigned to you'
} as const;

// ---------------------------------------------------------------- Review your details (app/owner/review)
export const REVIEW = {
  title: 'Review your details',
  description: 'Check and correct your details and your car before you sign.',
  back: 'Owner portal',
  kicker: 'Before you sign',
  lead: 'Your agreements are filled in from these. Correct anything that is wrong, then sign.',
  you: 'You',
  youNote: 'A change to your legal name or email: tell us, it changes your agreements.',
  phone: 'Phone',
  street: 'Street address',
  unit: 'Unit (optional)',
  city: 'City',
  postal: 'Postal code',
  setUp: 'Set up by CarmaCars',
  vin: (v: string) => `VIN ${v}`,
  plate: 'Plate',
  colour: 'Colour',
  odometer: 'Odometer (km)',
  insurer: 'Your insurer now',
  lease: 'Lease company',
  lender: 'Lender',
  insuranceFee: 'Insurance Fee a month',
  trackerFee: 'Tracker Fee a month',
  share: 'Revenue Share',
  firstLast: 'First and last month, before HST',
  signed: 'Its Vehicle Schedule is signed. To change anything, message us.',
  saved: 'Saved. Your documents are filled in again with these details. We were told.',
  save: 'Save corrections',
  saving: 'Saving',
  nothing: 'Nothing here can be changed now',
  sign: 'Everything is right: sign',
  terms: 'Something about the terms is not what we agreed? Message us before you sign.'
} as const;

// ---------------------------------------------------------------- the guide (app/owner/guide; features/guides)
export const GUIDE = {
  title: 'Owner guide', partnerTitle: 'Partner guide',
  description: 'Your cars, your money and your paperwork, step by step.',
  kicker: 'User guide',
  edition: (day: string) => ` · Edition of ${day}`,
  pdf: 'Download PDF',
  print: 'Print or save as PDF',
  pdfUpdated: 'PDF updated',
  pdfStale: (day: string) => `; this page was updated ${day}.`,
  // REQ-1039 (Dec 12): no stored PDF is not news to a reader (Print or save as PDF is the button beside it)
  noPdf: '',
  webUpdated: (day: string) => `Updated ${day}.`,
  emptyTitle: 'This guide is being written.',
  emptyAdmin: 'Publish it in Admin > Settings > Guides.',
  emptyAsk: (email: string, phone: string | null) => `Questions in the meantime: ${email}${phone ? ` or ${phone}` : ''}.`,
  contents: 'Contents',
  chapter: (n: number) => `Chapter ${n}`,
  start: 'Before you begin',
  reference: 'Keep this page handy',
  signInAt: 'Sign in at',
  landsOn: (where: string) => `You land on ${where}.`,
  talk: 'Talk to us',
  email: 'Email',
  phone: 'Phone',
  tell: 'Tell us your name, the booking or car, and what you see on the screen.',
  search: 'Search this guide',
  clear: 'Clear',
  hits: (n: number, q: string) => (n ? `${n} ${n === 1 ? 'part matches' : 'parts match'} "${q}".` : `Nothing in this guide matches "${q}".`)
} as const;

/** The guide's search: the words of a query (accents and case ignored; one-letter words dropped), and whether a text holds them all. */
export const guideNorm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
export const guideWords = (q: string) => guideNorm(q).split(/\s+/).filter((w) => w.length > 1);
export const guideHas = (words: string[], ...texts: string[]) => words.every((w) => texts.some((t) => guideNorm(t).includes(w)));
