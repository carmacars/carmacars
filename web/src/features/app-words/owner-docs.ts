// The words of this area's pages, read by the website's page and the app's screen alike (REQ-844 APP+WEB rule: one
// copy, so a change shows in both). No imports.

const TZ = 'America/Toronto';
/** "December 7, 2026" in Toronto. */
export const longDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(iso));
/** "Signed on screen on December 7, 2026" (Forms A and B, the partner agreement). */
export const signedHow = (method: string | null, signedAt: string | null) => `Signed ${method === 'paper' ? 'on paper' : 'on screen'}${signedAt ? ` on ${longDay(signedAt)}` : ''}`;

// ---------------------------------------------------------------- shared by the pages
export const COMMON = {
  documents: 'Documents',
  backToDocuments: 'Back to Documents',
  ownerPortal: 'Owner portal',
  home: 'Home',
  readOnly: 'Read only.',
  signed: 'Signed',
  waitingReview: 'Waiting for our review',
  nothingElseForm: 'Nothing else to do for this form.',
  nothingElse: 'Nothing else to do.',
  openSignedCopy: 'Open the signed copy',
  signHereNote: 'Every agreement is signed here, with the e-signature. Your documents are in',
  notFound: 'This page could not be found.'
} as const;

// ---------------------------------------------------------------- /owner/documents
export const DOC_KIND: Record<string, string> = { form_a_trust_declaration: 'Form A', form_b_lease_summary: 'Form B', form_c_finance_permission_ack: 'Form C, signed', form_d_power_of_attorney: 'Form D, signed', enrollment_agreement: 'Enrollment Agreement', title_agreement: 'Title-Holding and Lease Agreement', additional_vehicle_schedule: 'Additional Vehicle Schedule', vehicle_schedule: 'Vehicle Schedule', ownership_permit: 'Ownership permit', owner_id: "Driver's licence", owner_insurance_proof: 'Insurance slip', finance_party_permission: 'Lender or lessor permission', lien_payout_letter: "Lender's payout letter", corporate_documents: 'Corporate documents', uvip: 'Used Vehicle Information Package', safety_certificate: 'Safety Standards Certificate', new_registration: 'New ownership permit', insurer_confirmation: 'Insurer confirmation', owner_invoice: 'Invoice', owner_statement: 'Statement', registry_form: 'Registry form' };
export const kindWord = (kind: string) => DOC_KIND[kind] ?? kind.replace(/_/g, ' ');

export const DOCS = {
  title: 'Documents',
  purpose: 'Your signed agreements and schedules, and the values for each vehicle\'s registry forms.',
  partnerTitle: 'Your partner agreement',
  partnerBody: 'Your cars, our commission and how we pay you. Read it and sign on screen; the signed copy is listed below once it is countersigned.',
  partnerButton: 'Partner agreement',
  screenTitle: 'Forms signed on screen',
  screenBadge: 'SIGN',
  screenMeta: 'Sign it on this screen',
  witnessTitle: 'Forms to sign with witnesses',
  filesTitle: 'Agreements and files',
  filesEmpty: 'Your agreements appear here once they are ready to sign.',
  signNow: 'Sign them now',
  previewLink: 'Read your agreements, filled in',
  previewRest: ': terms pending approval. You can sign once CarmaCars approves your terms.',
  govTitle: 'Government forms',
  govBody: 'The ServiceOntario registration forms of each car, filled in by themselves from your application once its terms are approved, and again when a value changes. Sign each one on screen; then print it and sign it in ink at the registry.',
  govBadge: 'FORM',
  govEmpty: 'Made by themselves for each car once its terms are approved.',
  govPay: 'You pay ServiceOntario, the inspection station and the appraiser directly. CarmaCars does not collect these amounts.',
  sign: 'Sign',
  signAgain: 'Sign again'
};
export const screenFormStatus = (status: string, method: string | null) => (status === 'signed' ? `Signed ${method === 'paper' ? 'on paper' : 'on screen'}` : 'To sign');
export const witnessIntro = (forms: Array<{ status: string }>) => `Form D of your Title Agreement is signed on screen with two witnesses beside you, and Form C with one, on the same device. ${forms.every((f) => f.status === 'approved') ? 'All approved.' : `${forms.filter((f) => f.status !== 'approved').length} still to finish.`}`;
export const govFormKind = (f: { official?: boolean; status: string; has_pdf: boolean }) => (f.official ? (f.status === 'signed' || f.status === 'filed' ? 'Official form, signed' : 'Official form, filled for you') : f.has_pdf ? 'Pre-filled PDF' : 'Data sheet');
export const madeOn = (day: string) => `Made ${day}`;
export const missingList = (items: string[]) => `Missing: ${items.join(', ')}`;

// the witnessed forms (Forms C and D) in the Documents list
export const WITNESSED_STATUS: Record<string, string> = { needed: 'To sign', uploaded: 'Waiting for our review', approved: 'Signed', rejected: 'To sign again' };
export const WITNESSED = {
  whatToFix: 'What to fix',
  how: (witnesses: number) => `Sign it on screen with ${witnesses === 2 ? 'your two witnesses' : 'your witness'} beside you on the same device: you sign, then ${witnesses === 2 ? 'each witness types their name' : 'your witness types their name'}.`,
  button: (code: string) => `Sign ${code === 'C' ? 'Form C' : 'Form D'} on screen`
} as const;

// ---------------------------------------------------------------- /owner/sign
export const SIGN = {
  pageTitle: 'Sign your documents',
  kickerSome: (n: number) => `${n} to sign, one signature`,
  kickerNone: 'Signing',
  titleSome: 'Sign your documents',
  titleNone: 'Nothing to sign here',
  lead: 'Everything is filled in from what you already gave us. Check the values below, fix anything that is wrong, then sign once for all of them. It takes about a minute.',
  cosignTitle: 'Signed by you',
  cosignBody: 'Every Owner named in the Title Schedule signs. The agreements take effect when the last one signs; CarmaCars countersigns then.',
  cosignState: (status: string) => (status === 'signed' ? 'signed' : 'waiting for their signature (we emailed them their own link)'),
  emptyIntake: 'We are preparing the terms for your vehicles. We email you when your documents are ready.',
  emptyDone: 'Your signed documents are in Documents.',
  docsTitle: (n: number) => `The documents (${n})`,
  docsLead: 'The full text of each, word for word. Open any of them to read it.',
  signTitle: 'Sign',
  // the key values
  signingAs: 'Signing as', address: 'Address', emailPhone: 'Email and phone', payoutsTo: 'Payouts to', commission: 'Commission', insurance: 'Your insurance', cars: 'Cars', noCars: 'None yet',
  notRegistered: 'not registered yet',
  commissionValue: (pct: string) => `${pct} of rental revenue to CarmaCars`,
  // the checklist notes
  noteFormD: 'sign it on screen with your two witnesses beside you',
  noteFormC: 'sign it on screen with your witness beside you',
  noteBanking: 'set up in Banking',
  noteRegistry: 'print it filled in and sign it in ink',
  // the consent line under the signing steps
  consent: (count: number, cosigners: Array<{ name: string; status: string }>) => `By pressing Sign you sign ${count > 1 ? `these ${count} documents` : 'this document'} electronically, with the same effect as signing on paper. We record the time, your IP address and device. ${cosigners.some((c) => c.status !== 'signed') ? `Every Owner named in the Title Schedule signs with their own link (${cosigners.map((c) => c.name).join(', ')}); CarmaCars countersigns when the last one signs.` : 'CarmaCars countersigns at the same moment.'}`,
  button: (count: number) => (count > 1 ? `Sign all ${count}` : 'Sign'),
  // before approval
  previewKicker: 'Terms pending approval',
  previewTitle: 'Your agreements, filled in',
  previewLead: 'Read them now: they are filled in from your application. CarmaCars sets your fees and Revenue Share when it approves your terms; then you check them and sign once.',
  previewAlert: 'Preview',
  previewSummary: 'What we filled in',
  previewDocsLead: (pending: string) => `The full text of each, word for word, as you will sign it. Values still to be set read ${pending}.`,
  previewEmail: 'We email you when they are ready.',
  previewButton: 'Sign after approval',
  previewWhy: 'Signing opens once CarmaCars has approved the documents: we email you',
  // trouble
  troubleTitle: 'Your documents did not load',
  troubleBody: 'Something went wrong on our side while getting your documents ready. Nothing was signed and your details are safe.',
  troubleRetry: 'Try again',
  troubleBack: 'Back to the owner portal',
  troubleCall: 'If it keeps happening, call or email us and we will sort it out.'
} as const;

// the progress list and the key values (the signing pages)
export const PROGRESS = {
  title: 'Your documents',
  count: (done: number, total: number) => `${done} of ${total} signed`,
  open: 'Open',
  here: ' · in this package',
  summaryTitle: 'Check your details',
  notGiven: 'Not given yet',
  fix: 'Fix'
} as const;

// preparing the PDFs a signature is recorded against
export const PREPARE = {
  errorTitle: 'The documents are not ready yet',
  errorRest: 'Your details are safe; nothing was signed. Try again, or call us if it keeps happening.',
  retry: 'Try again',
  failed: 'We could not prepare the documents.',
  dropped: 'Your connection dropped.',
  loop: 'The documents were prepared but the page did not pick them up.',
  working: (done: number, total: number) => `Preparing your documents for signature${total > 1 ? ` (${Math.min(done + 1, total)} of ${total})` : ''}. This takes a few seconds; read them meanwhile.`,
  ready: ': ready'
} as const;

// ---------------------------------------------------------------- /owner/documents/screen/[code]
export const SCREEN_FORM = {
  pageTitle: 'Sign a form',
  kicker: 'Title-Holding and Lease Agreement',
  lead: 'Filled in from your records. Read it, then sign at the bottom. No witness is needed for this form. Several documents to sign?',
  leadLink: 'Sign them all at once',
  signTitle: (title: string) => `Sign ${title}`,
  consent: (title: string) => `By pressing Sign you sign ${title} electronically, with the same effect as signing on paper. We record the time, your IP address and device. CarmaCars countersigns at the same moment.`
} as const;

// ---------------------------------------------------------------- Forms C and D
export const WITNESS_FORM = {
  pageTitleC: 'Sign Form C on screen',
  pageTitleD: 'Sign Form D on screen',
  leadC: 'Filled in from your records. Sign it here with your witness beside you on the same device.',
  leadD: 'Filled in from your records. Sign it here with your two witnesses beside you on the same device. CarmaCars signs Part 2 at the same moment.',
  signTitle: (form: 'C' | 'D') => `Sign Form ${form}`,
  doneVehicle: (vehicle: string | null) => `${vehicle ? `${vehicle}. ` : ''}Nothing else to do for this form.`,
  ownerSigns: 'The owner signs',
  witnessLegend: (form: 'C' | 'D', i: number) => `${form === 'C' ? 'The witness' : `Witness ${i + 1}`}, beside you on this device`,
  witnessName: (form: 'C' | 'D', i: number) => `Witness${form === 'C' ? '' : ` ${i + 1}`}, full name`,
  hintC: 'Hand the phone or computer to your witness: an adult who watched you sign just now.',
  hintD: 'Hand the phone or computer to each witness in turn: two adults who watched you sign just now.',
  legalC: 'By pressing Sign, the owner signs Form C electronically and the witness confirms they saw it, each with the same effect as signing on paper. We record the time, the IP address and the device.',
  legalD: 'By pressing Sign, the owner signs Form D electronically and each witness confirms they saw it. We record the time, the IP address and the device. CarmaCars signs Part 2 from its stored signatures at the same moment.',
  signing: 'Signing',
  button: (form: 'C' | 'D') => `Sign Form ${form}`,
  errName: 'The witness types their full name.',
  errOwner: 'The witness is another adult, not the owner.',
  errSame: 'The two witnesses are two different people.',
  errSaw: (form: 'C' | 'D', i: number) => (form === 'C' ? 'The witness ticks the statement.' : `The ${i ? 'second' : 'first'} witness ticks the statement.`),
  errSteps: (hint: string) => `Finish the owner's signing steps: ${hint}.`,
  why: (hint: string) => `Finish the owner's signing steps above first: ${hint}`
} as const;
/** The owner's signing steps, as the witnessed forms name them. */
export const ownerStepsHint = (form: 'C' | 'D') => `the code, the reading, ${form === 'C' ? 'the initials, ' : ''}the consents and the signature`;
const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();
/** The witnesses' checks before Sign (one for Form C, two for Form D), by the error keys the form has always used. */
export function witnessErrors(form: 'C' | 'D', ownerName: string, names: string[], saw: boolean[]): Record<string, string> {
  const fe: Record<string, string> = {};
  const key = (i: number) => (form === 'C' ? { k: 'witness', s: 'saw' } : { k: `w${i + 1}`, s: `saw${i + 1}` });
  names.forEach((v, i) => {
    const { k } = key(i);
    if (v.trim().length < 3) fe[k] = WITNESS_FORM.errName;
    else if (squash(v) === squash(ownerName)) fe[k] = WITNESS_FORM.errOwner;
  });
  const [a = '', b = ''] = names;
  if (names.length === 2 && !fe.w2 && b.trim().length >= 3 && squash(a) === squash(b)) fe.w2 = WITNESS_FORM.errSame;
  saw.forEach((v, i) => { if (!v) fe[key(i).s] = WITNESS_FORM.errSaw(form, i); });
  return fe;
}

// ---------------------------------------------------------------- /owner/documents/forms/[id]/official
export const OFFICIAL = {
  pageTitle: 'Registry form',
  heading: (code: string, title: string | null) => `${code}${title ? `: ${title.replace(code, '').trim()}` : ''}`,
  boxTitle: 'Your form, filled from your records',
  missing: (items: string[]) => `Still missing: ${items.join(', ')}. Ask us to add it before you print it.`,
  body: 'This is the official ServiceOntario form, exactly as ServiceOntario publishes it. Only its empty text boxes are filled in, from your application and your vehicle.',
  inkTitle: 'Sign it on screen. Print it and sign it in ink.',
  inkBody: 'Your on-screen signature is kept with us as your agreement to the values; it is never put on the form. Tick its boxes and sign the printed form by hand, at the registry office or before you go, as we tell you.',
  download: 'Download the filled form',
  preparing: 'Preparing',
  downloaded: 'Downloaded. Check every value, then print it.',
  downloadedXfa: 'Downloaded. This form is an Adobe form: open it in Adobe Acrobat Reader (free) to see and print it; other PDF viewers show a blank page, as they do with the form from ServiceOntario.',
  notOpened: 'The form could not be opened. Try again.',
  filed: 'Filed at the registry.',
  signedNote: 'Signed. We file it at the registry with you.'
} as const;

// ---------------------------------------------------------------- /owner/sign/forms/[vehicle]
export const GOV_SIGN = {
  pageTitle: 'Sign your government forms',
  lead: 'Each form is filled in from your application and your car. Check it, then sign it.',
  none: 'Your government forms are made as soon as your terms are approved. We will email you when they are ready to sign.',
  signedOn: (when: string) => `You signed this form on ${when}.`,
  changed: 'A value on this form changed after you signed it. Check it again and sign it again.',
  /** The plate is the owner's to give; every other missing value is ours to fill in. */
  notSignable: (missing: string[]) => {
    const ours = missing.filter((m) => m !== 'Plate');
    return `${missing.includes('Plate') ? 'Add your plate first: this form needs it. ' : ''}${ours.length ? `We still fill in: ${ours.join(', ')}. ` : ''}It can be signed once that is done.`;
  },
  addPlate: 'Add the plate',
  ink: 'Signed in ink already: nothing to sign on screen.',
  show: 'Show the form',
  hide: 'Hide the form',
  toFill: 'to fill in',
  checked: (code: string) => `I have checked every value on ${code} and it is right.`,
  allSigned: 'Every government form for this car is signed. Print them and sign them in ink at the registry visit.',
  noneYet: 'Nothing to sign yet. We email you when the forms are ready.',
  checkFirst: 'Check each form above to sign.',
  boxTitle: (n: number) => `Sign ${n === 1 ? 'the form' : `the ${n} forms`}`,
  consent: (titles: string[]) => `I have checked each government form and I sign each one electronically: ${titles.join('; ')}. My signature is a record of my agreement to the values on the form; it is not put on the official form, and I sign the printed form in ink at the registry.`,
  button: (n: number) => (n === 1 ? 'Sign the form' : `Sign the ${n} forms`)
} as const;

// ---------------------------------------------------------------- /owner/sign/schedule/[id]
export const SCHEDULE = {
  pageTitle: 'Updated Vehicle Schedule',
  kicker: 'Updated Vehicle Schedule',
  from: (day: string) => `From ${day}, once you sign. Your current terms stay in place until then.`,
  whatChanges: 'What changes',
  term: 'Term', now: 'Now', updated: 'Updated',
  insurance: 'Insurance Fee a month', tracker: 'Tracker Fee a month', share: 'Revenue Share',
  textTitle: 'The text you sign',
  docTitle: (vehicle: string) => `Updated Vehicle Schedule, ${vehicle}`,
  docsLabel: 'this updated Vehicle Schedule',
  signed: (number?: string) => `Signed. Your updated Vehicle Schedule${number ? ` ${number}` : ''} is in force from its date. The signed copy is in Documents.`,
  signing: 'Signing',
  button: 'Sign',
  why: 'Finish the signing steps above first: the code, the reading, the consents and the signature'
} as const;

// ---------------------------------------------------------------- /owner/partner-agreement and /owner/referral-agreement/[id]
export const PARTNER = {
  kicker: (n: string) => `Partner ${n}`,
  lead: 'Filled in from your partner record. Read it, then sign at the bottom. Something wrong? Tell us before you sign and we fix it.',
  signTitle: 'Sign the partner agreement',
  consent: 'By pressing Sign you sign the partner agreement electronically, with the same effect as signing on paper. We record the time, your IP address and device. CarmaCars countersigns at the same moment.'
} as const;
export const REFERRAL = {
  carsOf: (who: string) => `The cars of ${who}.`,
  kicker: (who: string) => `The cars of ${who}`,
  lead: 'Filled in from the referral we agreed. Read it, then sign at the bottom. Something wrong? Tell us before you sign and we fix it.',
  signTitle: 'Sign the Referral Override Agreement',
  signedOn: (signedAt: string | null) => `Signed${signedAt ? ` on ${longDay(signedAt)}` : ''}. Nothing else to do.`,
  consent: 'By pressing Sign you sign the Referral Override Agreement electronically, with the same effect as signing on paper. We record the time, your IP address and device. The Company countersigns at the same moment.'
} as const;

// ---------------------------------------------------------------- one signature for documents (the app's copy of the signing steps)
// The website's signing steps (src/features/signing/EsignFlow.tsx and PackageSignForm.tsx) serve every portal, the renter's
// included; the app's signing of the owner's documents says the same words, from here.
export const ESIGN = {
  preparing: 'Preparing your signature…',
  codeOptional: 'Verify by code (optional)',
  stepCode: (required: boolean) => `Confirm it is you${required ? '' : ' (optional)'}`,
  confirmed: 'Confirmed',
  codeWhy: (first: string) => `We send a 6-digit code to ${first}'s phone or email on file. It shows the signature is yours.`,
  noChannel: (name: string) => `No mobile number or email is on file for ${name}. Ask CarmaCars to add one.`,
  channel: (channel: 'sms' | 'email', to: string, held: boolean) => `${channel === 'sms' ? 'Text' : 'Email'} to ${to}${channel === 'email' && held ? ' (our emails are delayed right now)' : ''}`,
  noMobile: 'No mobile number on file: the code goes by email.',
  send: 'Send the code', sendNew: 'Send a new code',
  codeSentTo: (to: string) => `Code sent to ${to}`,
  confirm: 'Confirm',
  devCode: (c: string) => `Test code (local only): ${c}`,
  stepRead: 'Read',
  readBox: (label: string) => `I have read ${label}.`,
  stepInitials: 'Initial the key terms',
  initialled: 'Initialled',
  clear: 'Clear',
  tapToInitial: 'Tap to initial here',
  drawDifferent: 'Draw different initials',
  initialsBox: (title: string) => `Initials box for ${title}: draw your initials`,
  saveInitials: 'Save initials',
  stepConsent: 'Consent',
  stepSign: 'Sign',
  fullName: 'Your full name, as on your ID',
  nameSaved: 'Name saved.',
  reuseSignature: 'Tap to sign with the signature you drew',
  sigBox: 'Your signature',
  checking: 'Saving your signature.',
  retry: 'Save my signature again',
  stepFailed: 'That step did not save: the connection dropped or the site is slow. Try again.',
  legal: 'Your electronic signature and initials are binding. We record the time, IP address and device of each step, and the place (from your device if you allow it, otherwise from your internet address), in a certificate attached to your signed copy. Your drawn signature is compared with the signature on your ID.',
  // what is still missing, in the order of the page
  missLoading: 'The signing steps are still loading. Wait a moment, or reload the page.',
  missCode: 'Confirm it is you: send the code and type it in, then press Confirm.',
  missRead: (label: string) => `Tick "I have read ${label}".`,
  missInitials: (done: number, total: number) => `Initial the key terms: ${done} of ${total} saved. Draw your initials in each box, then press Save initials under it.`,
  missConsents: 'Tick each consent box.',
  missName: 'Type your full name, as on your ID, above the signature box.',
  missNameSaving: 'Your name is still saving. Wait a moment, then press the button again.',
  missNameFailed: 'Your name did not save. Tap the name box, then tap outside it to save it again.',
  missSigFailed: 'Your signature did not save. Press "Save my signature again".',
  missSigBusy: 'Your signature is still saving. Wait a moment, then press the button again.',
  missSig: 'Draw your signature in the box.',
  missOther: 'A step did not save. Reload the page: the steps you finished stay saved.',
  // the package (one signature for several documents)
  packageDocs: (titles: string[]) => `One signature for these ${titles.length} documents: ${titles.join(', ')}.`,
  docsLabel: (n: number) => (n > 1 ? `these ${n} documents` : 'the document'),
  signing: 'Signing',
  finish: 'Finish the signing steps above first',
  done: 'Signed. Your signed copies are in your documents.',
  wrong: 'Something went wrong. Try again.'
} as const;
/** "RMR" from "Rita Marie Renter" (the website's initialsOf in PackageSignForm). */
export const initialsOf = (name: string) => name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).map((w) => w[0]!.toUpperCase()).join('').slice(0, 4) || 'X';

// ---------------------------------------------------------------- the sign page's lists, built once for the site and the app
export interface ProgressItem { key: string; label: string; done: boolean; note?: string | null; href?: string | null; here?: boolean }
export interface SummaryRow { label: string; value: string; fix?: string | null }
export interface ChecklistItem { code: string; label: string; status: 'done' | 'open'; vehicle_id?: string | null; vehicle_name?: string | null; detail?: string | null; how: string; preview?: boolean }
export const MODE: Record<string, string> = { managed: 'Managed', self_managed: 'Self-Managed', turo_only: 'Turo-Only' };

/** The checklist at the top of /owner/sign: what is in this package is marked; the rest says where it is done. */
export function signItems(items: ChecklistItem[], inPackage: (code: string) => boolean, previewHere: boolean): ProgressItem[] {
  return items.map((i, n) => ({
    key: `${i.code}-${i.vehicle_id ?? ''}-${n}`, label: `${i.label}${i.vehicle_name && i.code !== 'registry_form' ? `, ${i.vehicle_name}` : ''}`, done: i.status === 'done',
    note: i.status === 'done' ? null : i.how === 'paper' ? (i.code === 'form_d' ? SIGN.noteFormD : SIGN.noteFormC) : i.how === 'banking' ? SIGN.noteBanking
      : i.how === 'registry' ? i.detail ?? SIGN.noteRegistry : i.detail ?? null,
    href: i.preview && previewHere ? '#ow-preview' : i.how === 'paper' ? (i.code === 'form_d' ? '/owner/documents/form-d' : i.vehicle_id ? `/owner/documents/form-c/${i.vehicle_id}` : '/owner/documents#ow-wit') : i.how === 'banking' ? '/owner/account?tab=banking' : i.how === 'registry' ? '/owner/documents' : null,
    here: i.status !== 'done' && inPackage(i.code)
  }));
}
/** Which checklist codes the package on /owner/sign holds. */
export const inPackageOf = (packetDocs: number, formCodes: string[], partner: boolean) => (code: string) => ((code === 'enrollment' || code === 'title_holding' || code === 'schedule') ? packetDocs > 0
  : code === 'form_a' || code === 'form_b' ? formCodes.some((c) => `form_${c.toLowerCase()}` === code) : code === 'partner_agreement' ? partner : false);

interface RowOwner { owner_type: string; signer_name: string; corporation_name?: string | null; legal_name: string; address?: string | null; email?: string | null; phone?: string | null; payout?: string | null }
interface RowSchedule { vehicle_id: string; year: number | string; make: string; model: string; vin: string; plate: string | null; management_mode: string; insurance_fee_cents: number | null; tracker_fee_cents: number | null; revenue_share_bps: number | null; signed_at?: string | null; pending?: boolean }
type Fmt = { money: (cents: number | null) => string; pct: (bps: number) => string; pending: string };
const signingAs = (o: RowOwner) => (o.owner_type === 'corporation' ? `${o.signer_name}, for ${o.corporation_name ?? o.legal_name}` : o.signer_name);
/** The key values of the owner's agreements, each with where to fix it (preview: before approval, the terms pending). */
export function ownerRows(f: { owner: RowOwner; schedules: RowSchedule[] }, fmt: Fmt, preview = false): SummaryRow[] {
  const rows: SummaryRow[] = [
    { label: SIGN.signingAs, value: signingAs(f.owner), fix: '/owner/account' },
    { label: SIGN.address, value: f.owner.address ?? '', fix: '/owner/account' },
    { label: SIGN.emailPhone, value: [f.owner.email, f.owner.phone].filter(Boolean).join(', '), fix: '/owner/account' }
  ];
  for (const s of f.schedules.filter((x) => (preview ? x.pending : !x.signed_at))) {
    const head = `VIN ${s.vin}, plate ${s.plate ?? SIGN.notRegistered}. ${MODE[s.management_mode] ?? s.management_mode}: `;
    rows.push({ label: `${s.year} ${s.make} ${s.model}`, fix: `/owner/vehicles/${s.vehicle_id}`, value: preview ? `${head}Insurance Fee, Tracker Fee and Revenue Share ${fmt.pending.toLowerCase()}.`
      : `${head}Insurance Fee ${fmt.money(s.insurance_fee_cents)} and Tracker Fee ${fmt.money(s.tracker_fee_cents)} a month, Revenue Share ${s.revenue_share_bps === null ? fmt.pending.toLowerCase() : fmt.pct(s.revenue_share_bps)}.` });
  }
  if (!preview && f.owner.payout) rows.push({ label: SIGN.payoutsTo, value: f.owner.payout, fix: '/owner/account?tab=banking' });
  return rows;
}
interface RowPartner { partner: { signer_name: string; signer_title?: string | null; legal_name?: string | null; business_name: string; address: string }; commission_bps: number;
  insurance: { company?: string | null; policy?: string | null; expiry?: string | null }; cars: Array<{ name: string; plate?: string | null }> }
/** The key values of the partner agreement. */
export function partnerRows(p: RowPartner, pct: (bps: number) => string): SummaryRow[] {
  return [
    { label: SIGN.signingAs, value: `${p.partner.signer_name}${p.partner.signer_title ? `, ${p.partner.signer_title}` : ''}, for ${p.partner.legal_name || p.partner.business_name}`, fix: '/owner/account' },
    { label: SIGN.address, value: p.partner.address, fix: '/owner/account' },
    { label: SIGN.commission, value: SIGN.commissionValue(pct(p.commission_bps)), fix: null },
    { label: SIGN.insurance, value: [p.insurance.company, p.insurance.policy, p.insurance.expiry ? `expires ${p.insurance.expiry}` : null].filter(Boolean).join(', '), fix: null },
    { label: SIGN.cars, value: p.cars.map((c) => `${c.name}${c.plate ? ` (${c.plate})` : ''}`).join('; ') || SIGN.noCars, fix: null }
  ];
}
