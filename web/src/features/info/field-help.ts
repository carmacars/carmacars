// REQ-357: which fields are confusing (they need a help line and an (i) tip) and which forms open pre-filled from known data.
// web/tests/e2e/field-help-crawl.spec.ts walks the forms below as each role and fails on a confusing field with no (i), or a
// known field that opens empty. field-help.test.ts keeps the lists themselves honest. Add a word to CONFUSING when a new
// jargon field appears; add a form to PREFILL when a new form can know its person.
import { infoText } from './text.ts';

/** A field label that needs an (i): money, insurance and fleet words a renter, owner or new staff member may not know. */
export const CONFUSING = /\b(deposit|deductible|opcf|coverage|policy number|protection plan|hst|gst|vin|odometer|licence class|licence issuer|revenue share|commission|basis points?|payout|waiver|grace|lead time|buffer|adjuster|claim number|plate|trim|class|tier|e-?transfer|autopay|statement|flat monthly|yearly percentage|lockup)\b/i;

/** A catalog key an (i) may use for a label, when the label names one of the confusing words. */
export const TIP_KEYS: Array<[RegExp, string]> = [
  [/deposit/i, 'deposit'], [/deductible/i, 'deductible'], [/opcf/i, 'opcf27'], [/coverage/i, 'coverage'], [/policy number/i, 'policy_number'],
  [/protection plan/i, 'protection_plan'], [/\bhst\b/i, 'hst'], [/revenue share/i, 'revenue_share'], [/commission/i, 'commission']
];
export const tipFor = (label: string): string | undefined => { const k = TIP_KEYS.find(([re]) => re.test(label))?.[1]; return k && infoText(k) ? k : undefined; };

export type PreFillWho = 'renter' | 'owner' | 'admin' | 'cs' | 'sales' | 'fleet' | 'finance' | 'field';
/** A form that knows its person: the page, who opens it, and each field with the value it must open with (a test person's data). */
export interface PreFillForm { who: PreFillWho; path: string; fields: Array<{ label: RegExp; source: string; value: RegExp }> }
export const PREFILL: PreFillForm[] = [
  // the request form of a signed-in renter (renter profile: name, email, mobile)
  { who: 'renter', path: '/book/mercedes-benz-c300', fields: [
    { label: /^Last name$|^First name$/, source: 'renter.legal_name', value: /Riley|Renter/ },
    { label: /^Email$/, source: 'renter.email', value: /@example\.test$/ },
    { label: /^Mobile number$/, source: 'renter.mobile', value: /416\D*555\D*0142/ }] },
  // the renter's own contact details
  { who: 'renter', path: '/account/profile', fields: [{ label: /^Mobile$/, source: 'renter.mobile', value: /416\D*555\D*0142/ }] }
];
