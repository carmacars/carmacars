// How a renter can pay and when the deposit is taken, once for every public page (REQ-1317, REQ-412, REQ-1107): the page
// that asks for the money is Sign and pay (features/money/pay-choice.ts), and these are its rules in words. Pure.
import type { SiteFacts } from './types';
import { pct } from './format.ts';

const clock = (h: number) => (h === 0 ? 'midnight' : h === 12 ? 'noon' : `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`);
const times = (n: number) => (n === 2 ? 'twice' : `${n} times`);
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
type PayFacts = Pick<SiteFacts, 'deposit_timing' | 'deposit_auto_hour' | 'card_payments' | 'debit_deposit_multiplier' | 'offline_deposit_multiplier' | 'debit_deposit_fee_bps'>;

/** The copy names the debit fee while Program settings charge one. At a fee of 0 the words leave every sentence by themselves. */
export const debitFeeWords = (s: string, charged: boolean): string => (charged || !/fee/.test(s) ? s
  : s.replace(/with a higher deposit and a fee, both shown/g, 'with a higher deposit, shown').replace(/with a higher deposit and a fee/g, 'with a higher deposit')
    .replace(/, and a fee is added\. You see both before/g, '. You see it before').replace(/(?:, and debit adds a fee|,? and a fee is added), both shown before you pay/g, ', shown before you pay').replace(/, and (?:a debit card|debit) adds a fee|, and a fee is added/g, ''));

/** {{payWays}}, {{depWhen}}, {{DepWhen}} and {{depOther}}, and debitFee ('' when none is charged). A fact the database does not send yet reads as today's setting. */
export function payTokens(f: PayFacts): Record<string, string> {
  const card = f.card_payments !== false;
  const when = f.deposit_timing === 'handover' ? 'at the handover' : `at ${clock(f.deposit_auto_hour ?? 8)} on pickup day`;
  const debit = Number(f.debit_deposit_multiplier ?? 2), offline = Number(f.offline_deposit_multiplier ?? 2), fee = f.debit_deposit_fee_bps ?? 0;
  const feeWords = fee > 0 ? `, and a ${pct(fee)} processing fee on that deposit is added to the rental` : '';
  const same = card && debit === offline;
  const other = [
    ...(card && (debit > 1 || fee > 0) ? [`With a debit card${same ? ' or by e-Transfer' : ''} the deposit is ${debit > 1 ? times(debit) : 'the same as'} the credit card amount${same && fee > 0 ? `. With debit, a ${pct(fee)} processing fee on that deposit is added to the rental` : feeWords}.`] : []),
    ...(!same && offline > 1 ? [`By e-Transfer the deposit is ${times(offline)} the ${card ? 'credit card' : 'listed'} amount.`] : [])
  ];
  return { payWays: card ? 'credit card, debit card or e-Transfer' : 'e-Transfer', depWhen: when, DepWhen: cap(when), depOther: other.join(' '), debitFee: card && fee > 0 ? pct(fee) : '' };
}

const NAME = "(your|their|the renter['’]s)( own)? name";
/** Landing pages, guides and renting terms are kept in the database (many written by the drafting job, some by a person) and
 *  still say the rules of before Sign and pay took a debit card or an e-Transfer (6715), before the deposit moved to pickup
 *  day (REQ-412) and before a long rental's deposit became a hold (7418). Each old sentence reads as today's rule, with the
 *  settings' tokens, whoever wrote it; the text kept in the database is not touched. */
const OLD_RULES: Array<[RegExp, string]> = [
  [/\b(a)n valid driver/gi, '$1 valid driver'],
  // when the deposit is taken
  [/\bAbout (?:\{\{depLead\}\}|1 hour) before pickup/g, '{{DepWhen}}'],
  [/(?:\babout )?(?:\{\{depLead\}\}|\b1 hour) before pickup/g, '{{depWhen}}'],
  [/\b(On|For) (?:a rental|rentals) of (?:\{\{holdDays\}\}|\d+) days or less,? (it|the deposit) is a hold on your card\.(?: (?:On|For) (?:a longer rental|longer rentals|anything longer),? (?:it|the deposit) is charged,?(?: and)?(?: then| later)? refunded[^.]*\.)?/g,
    'On a card the deposit is a hold, not a charge, renewed before it lapses on a longer rental.'],
  // debit cards
  [/The deposit is the one shown on the car['’]s page, (?=taken from your debit card)/g, '{{depOther}} It is '], [/It is the deposit shown on the car['’]s page, (?=released)/g, '{{depOther}} It is '],
  [/The deposit shown on the car['’]s page (?=(?:comes off|is taken from) the same card)/g, '{{depOther}} The deposit '],
  [new RegExp(`Most of our cars need a credit card in ${NAME}(?: for the payment and the deposit)?\\.`, 'g'), 'You can pay for any of our cars by {{payWays}}, in your own name.'],
  [/The cars (?:listed )?on this page are the exceptions?: (?:on each of them, )?/g, 'The cars on this page need no credit card at all: '],
  [/; the others need a credit card\b/g, '; on the others a debit card works too'], [/Other cars need a credit card\./g, 'Our other cars take a debit card too.'],
  [/No\. (?=(?:CarmaCars|\{\{brand\}\}|The payment and the deposit) needs? a credit card in )/g, 'Yes. '],
  [/Debit cards? (?:and|or) prepaid cards? are not accepted|Debit and prepaid cards are not accepted/g, 'Prepaid cards are not accepted'],
  [/Debit cards are not accepted on this page/g, 'Debit cards are accepted too'],
  [/(name on the booking and (?:on )?)the credit card/g, '$1your card'], [/The credit card must be in the renter/g, 'The card must be in the renter'],
  [/the credit card you paid with/g, 'the card you paid with, if you paid by card'],
  [/^Yes, in your own name\. (?=It holds the deposit)/g, 'No. You can pay by {{payWays}}, in your own name. ']
];
/** "a credit card in your own name", unless the sentence is about the card's own rental coverage: only a credit card has that. */
const A_CARD = new RegExp(`\\b(a) credit card (?:in ${NAME}|with (your) name on it)`, 'gi');
const cardWords = (s: string) => s.replace(/[^.!?]+[.!?]*/g, (x) => (/coverage|insurance|cover the car/i.test(x) ? x : x.replace(A_CARD, '$1 credit card, debit card or e-Transfer in $2$4$3 name')));
export const todaysRules = (s: string): string => cardWords(OLD_RULES.reduce((t, [re, to]) => t.replace(re, to), s));
/** Every sentence of a page's data. */
export function todaysPage<T>(v: T): T {
  if (typeof v === 'string') return todaysRules(v) as T;
  if (Array.isArray(v)) return v.map(todaysPage) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, todaysPage(x)])) as T;
  return v;
}
