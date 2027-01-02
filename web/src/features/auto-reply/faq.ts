// Auto-replies (release 36, migration 2110; plain code since REQ-835): the pure part. A question that came in by text, email,
// WhatsApp, Messenger or Instagram is answered only from the site's FAQ (the FAQ page's questions and answers with their
// {{tokens}} filled, and the owners' FAQ). pickAnswer chooses the entry that clearly answers it; anything it is not sure of
// goes to staff. Nothing here calls the database (server/auto-reply.ts does).

import { TEXT_MAX } from '../api-access/plain-words.mjs';

export type Channel = 'sms' | 'email' | 'chat' | 'whatsapp' | 'messenger' | 'instagram' | 'portal';
export interface FaqEntry { key: string; q: string; a: string }
export interface ModelAnswer { faq: string[]; answer: string; confident: boolean; confidence: number }

const STOP = new Set(('a an and are as at be by can do does for from have how i if in is it me my of on or our the there this to we what when where which who '
  + 'will with you your can i are there please hi hello thanks thank much get got any').split(' '));
/** The words of a text that carry its meaning (lower case, no stop words, a plural's s dropped). */
export function words(s: string): string[] {
  return (s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9$]+/g) ?? [])
    .filter((w) => w.length > 1 && !STOP.has(w)).map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w));
}

/** The k FAQ entries that share the most meaningful words with the question (the question's own words count twice). */
export function closest(question: string, faq: FaqEntry[], k = 4): FaqEntry[] {
  const q = new Set(words(question));
  if (!q.size) return [];
  return faq.map((e) => {
    const inQ = words(e.q), inA = new Set(words(e.a));
    let s = 0;
    for (const w of new Set(inQ)) if (q.has(w)) s += 2;
    for (const w of inA) if (q.has(w)) s += 1;
    return { e, s };
  }).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.e);
}

/** r40 (the owner, Nov 12: "make it more informative and obvious that it's ai"): every automatic answer says plainly it is
 *  the AI assistant answering from the FAQ, and that a person follows up. */
export const AI_LABEL = {
  sms: { before: 'CarmaCars automatic reply: ', after: ' Anything else? Just ask.' },
  other: { before: 'This is an automatic answer from CarmaCars.\n\n', after: '\n\nIf this does not answer your question, reply and we will help you.' }
} as const;

export function tidy(s: string): string {
  return s.replace(/\s*\u2014\s*/g, ', ').replace(/\u2013/g, '-').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').replace(/^(hi|hello|hey)[^a-z0-9]*\s*/i, '').trim();
}

/** A question worth answering: some words, not a one-word "ok", "thanks" or "stop" (opt-outs are the phone line's). */
export function isQuestion(text: string): boolean {
  const t = text.trim();
  if (/^(stop|start|unstop|unsubscribe|cancel|end|quit|help|yes|no|ok|okay|thanks|thank you|k|y|n)[.!]*$/i.test(t)) return false;
  // r40: only a basic, clear question gets an automatic answer: a question mark or a question word, and a few words
  const asks = /\?/.test(t) || /^(what|when|where|how|do|does|can|is|are|which|who|why|will|should|could|would)\b/i.test(t);
  return asks && t.split(/\s+/).filter(Boolean).length >= 3 && words(t).length >= 1;
}

/** REQ-266 (Nov 12 and Nov 29: automatic replies by text, social and email only for basic, clear questions; never bookings,
 *  payments or complaints): a message about a booking, money or a complaint always goes to a person. */
const PERSON_ONLY = /\b(book(s|ed|ing|ings)?|reserv\w*|cancel\w*|extend\w*|extension|pay|paid|paying|payment\w*|charg\w*|refund\w*|deposit\w*|invoice\w*|cards?|e-?transfer\w*|receipt\w*|complain\w*|complaint\w*|terrible|awful|worst|scam\w*|rude|angry|upset|unacceptable|disappointed|damage\w*|accident\w*)\b|\bcc-?\d{3,}/i;
/** renter: they have a booking, so any question about money is about their own. */
export const needsPerson = (text: string, renter = false): boolean => PERSON_ONLY.test(text) && (renter || !generalQuestion(text));
/** REQ-1463: "Is there a deposit?" asks about our rules, not about their case: the FAQ may answer it (the owner, Dec 26: code first). */
const THEIR_CASE = /\b(my|mine|i'?ve|paid|sent|charg\w*|refund\w*|cancel\w*|complain\w*|invoice\w*|receipt\w*|scam\w*|already|extend\w*|extension|yesterday|today|was|were|did|why|waiv\w*|later|back|high\w*|lower|less|reduc\w*|broken|declin\w*|twice|instal\w*)\b|n'?t\b/i;
const generalQuestion = (text: string) => isQuestion(text) && /\b(deposits?|cards?|e-?transfer|pay|payments?)\b/i.test(text) && !THEIR_CASE.test(text) && text.trim().split(/\s+/).length <= 14 && !SHARP.test(text);
const SHARP = /\b(terrible|awful|worst|rude|angry|upset|unacceptable|disappoint\w*|lawyer|police|accident|damage\w*|fraud\w*|stolen|sue)\b/i;

/** REQ-1463: they offer us a car, or sell us something: a list of our rental cars is no answer (Dec 26: a car owner and a shipping company each got one). */
const NOT_RENTING = /\b(owner(ship)? (rental )?(program|programme)|co-?owner\w*|(transfer\w*|add\w*|keep\w*) (the |sole |legal )*ownership|ownership or registration|managed (rental|fleet|program)|rental management|(rent(ing)? out my|list(ing)? my) (own )?(car|vehicle|suv|truck|van)\b|rent(ing)? my (own )?(car|vehicle|suv|truck|van) (out|with you|through you)\b|(monthly|net) owner (payout|income))|\b(we|i) (can |will |would |are able to |be able to )*(provide|send|offer) (you )?(with )?(an? )?(accurate |free |competitive )*(quot(e|ation)|storage|rates)\b|\b(your|the) (order|inquiry|enquiry) (with us|regarding)\b/i;
export const notRenting = (text: string): boolean => NOT_RENTING.test(text);

/** An email that must never get an automatic answer: from a robot or a list, an automatic reply, a bounce, our own address. */
export function robotEmail(h: Record<string, string>, from: string, ownDomains: string[] = ['carmacars.ca']): boolean {
  const auto = (h['auto-submitted'] ?? '').toLowerCase();
  if (auto && auto !== 'no') return true;
  if (/^(bulk|list|junk|auto_reply)$/i.test((h.precedence ?? '').trim())) return true;
  if (h['list-id'] || h['list-unsubscribe'] || h['x-autoreply'] || h['x-autorespond'] || h['x-auto-response-suppress']) return true;
  const a = from.toLowerCase();
  if (/(^|[<\s._+-])((no[-_.]?reply|do[-_.]?not[-_.]?reply)([._-][a-z0-9._-]*)?|mailer-daemon|postmaster|bounces?|notifications?)(\+[^@\s]*)?@/.test(a)) return true;
  // system senders by domain: Google (Workspace alerts come from *.bounces.google.com)
  if (/@([a-z0-9-]+\.)*(google\.com|googlemail\.com)>?\s*$/.test(a.trim())) return true;
  return ownDomains.some((d) => new RegExp(`@([a-z0-9-]+\\.)*${d.replace(/\./g, '\\.')}>?$`).test(a.trim()));
}

// REQ-1412: mail nobody renting or offering a car writes. Deliberately narrow: a customer must never be lost, so only a first
// message (not a reply) with a sales pitch's own words counts, and never one that speaks of renting or of the writer's own car.
const PITCH = /\bpartnerships team\b|\bpartnership with carma\s?cars\b|\baffiliate (program|programme|partner)|\bdonation (collection|request)\b|\b(guest post|backlinks?|link[- ]building|seo services)\b|\bbook a (quick |short )?demo\b|\bfree (gift|trial) for your (passengers|customers|renters|guests|business)\b/i;
// anyone who may want to rent, or has a car for us: kept
const WANTS_US = /\b(i|we)\b[^.?!\n]{0,40}\b(rent|renting|need|book|reserve|hire|lease|list|looking for)\b|\blooking (to rent|for \d+ cars)\b|\b(my|our)( own)?( \w+)? (car|vehicle|suv|truck|van|tesla|fleet)s?\b|\bi (own|have)\b/i;
const JOB_SUBJECT = /\bjob application\b|\bemployee portal\b|\btraining module\b|\bapplication\b.{0,40}\b(sales supervisor|coordinator|representative)\b/i;
// a seller answering or billing our own office, in words no renter writes (replies too)
const SELLER = /\bcarma ?cars (purchasing|procurement) team\b|\bthank(s| you) for your (e-?mail|inquiry|enquiry) (regarding|about) (shipping|freight|logistics)\b|\bsea and air quotations?\b|\bconfirm your preferred installation date\b/i;
export function isColdPitch(subject: string, body: string): boolean {
  if (/^\s*(re|fwd?|aw)\s*:/i.test(subject)) return false;
  const t = `${subject}\n${body.slice(0, 3000)}`;
  return PITCH.test(t) && !WANTS_US.test(t);
}

/** REQ-1295: a real sender who is not a customer (a government office, a marketing desk, a reply to our own hiring
 *  emails): no lead is made. The email itself is still stored and listed under Unmatched. */
export function notACustomer(from: string, subject: string, body = ''): boolean {
  if (isColdPitch(subject, body) || (JOB_SUBJECT.test(subject) && !WANTS_US.test(`${subject}\n${body}`))) return true;
  if (SELLER.test(body.slice(0, 3000)) && !WANTS_US.test(body)) return true;
  const a = from.trim().toLowerCase();
  // the bank's own notice about money we sent: never a lead
  if (a.endsWith('@ib.rbc.com') || /^interac e-?transfer:.*\bsuccessfully deposited\b/i.test(subject.trim())) return true;
  if (/@([a-z0-9-]+\.)*(gc\.ca|ontario\.ca|interac\.ca)>?$/.test(a)) return true;
  if (/(^|<)(affiliates?|newsletter|marketing)@/.test(a)) return true;
  return /your carmacars interview/i.test(subject);
}

/** REQ-1380: addressed (To, Cc, or forwarded from) the insurance desk, which writes under its own company name: a lead for a
 *  person to answer, never an automatic CarmaCars email. */
export const toInsuranceDesk = (h: Record<string, string>): boolean =>
  ['to', 'cc', 'delivered-to', 'x-original-to', 'x-forwarded-to', 'x-forwarded-for'].some((k) => /blind[\s._-]*spot/i.test(h[k] ?? ''));

/** The reply email as MIME (text only), answering the message it replies to (In-Reply-To, References). */
export function replyMime(o: { from: string; to: string; subject: string; text: string; inReplyTo: string | null; id: string; date: Date }): string {
  const enc = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(s)))}?=`);
  const subject = /^re:/i.test(o.subject.trim()) ? o.subject.trim() : `Re: ${o.subject.trim() || 'Your question'}`;
  const ref = o.inReplyTo ? `<${o.inReplyTo.replace(/[<>\s]/g, '')}>` : null;
  return [
    `From: ${o.from}`, `To: ${o.to}`, `Subject: ${enc(subject.slice(0, 200))}`, `Date: ${o.date.toUTCString()}`, `Message-ID: <${o.id}>`,
    ...(ref ? [`In-Reply-To: ${ref}`, `References: ${ref}`] : []),
    'Auto-Submitted: auto-replied', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '',
    o.text.replace(/\r?\n/g, '\r\n'), ''
  ].join('\r\n');
}

/** REQ-1145: a message worth an answer: a question, or a few words that ask for something (dates, a car, a price). Not "ok",
 *  "thanks", STOP or a one-word reply; the assistant hands anything it is not sure of to a person. */
export function worthAnswering(text: string): boolean {
  if (isQuestion(text)) return true;
  const t = text.trim();
  if (/^(stop|start|unstop|unsubscribe|cancel|end|quit|help|yes|no|ok|okay|thanks|thank you|k|y|n)[.!]*$/i.test(t)) return false;
  return t.split(/\s+/).filter(Boolean).length >= 4 && words(t).length >= 2;
}

/** REQ-1459: a text names one car. An answer that lists several keeps the first, and the link to the rest. */
export function oneCar(answer: string): string {
  const rows = answer.split(/\n+/).map((l) => l.trim()).filter(Boolean), is = (l: string) => /^(\u2022|[-*]|\d+[.)]) /.test(l), first = rows.findIndex(is);
  if (rows.filter(is).length < 2) return answer;
  return [...rows.slice(0, first), `${rows[first]!.replace(/^\S+ /, '').replace(/[.\s]+$/, '')}.`, 'See the rest: carmacars.ca/cars.', ...rows.slice(first + 1).filter((l) => !is(l))].join(' ');
}

/** An answer with the automatic-reply label of its channel, cut to fit one text. By text: one car and whole sentences, in TEXT_MAX characters
 *  with the label; '' when not even its first sentence fits, and somebody answers instead (REQ-1459). */
export function labelled(answer: string, channel: Channel): string {
  const lab = AI_LABEL[channel === 'sms' ? 'sms' : 'other'];
  const max = (channel === 'sms' ? TEXT_MAX : 1200) - lab.before.length - lab.after.length;
  let a = tidy(channel === 'sms' ? oneCar(answer) : answer);
  if (channel === 'sms') {
    let t = '';
    for (const s of a.split(/(?<=[.!?])\s+|\n+/)) { if ((t + s).length > max) break; t += `${s} `; }
    return t ? `${lab.before}${t.trim()}${lab.after}` : '';
  }
  // too long: whole sentences or whole lines, never a sentence cut in the middle (REQ-1529)
  if (a.length > max) { const cut = a.slice(0, max), end = Math.max(cut.lastIndexOf('\n'), ...[...cut.matchAll(/[.!?](?=\s)/g)].map((m) => m.index + 1)); a = end > 40 ? cut.slice(0, end).trim() : `${a.slice(0, max - 1).replace(/\s+\S*$/, '')}…`; }
  return `${lab.before}${a}${lab.after}`;
}

/** REQ-1570 (the owner, Jan 2 2027): somebody with no booking who is told where we are is first told to book: no car is held without one. */
export const NOT_HELD = 'Book first: no car is held until you book and pay, carmacars.ca/cars.';
export function warnUnheld(answer: string, channel: Channel): string {
  if (!/1571 The Queensway|come by|see the car/i.test(answer) || /until you (book|pay)/i.test(answer)) return answer;
  const lab = AI_LABEL[channel === 'sms' ? 'sms' : 'other'];
  return labelled(`${NOT_HELD} ${answer.replace(lab.before, '').replace(lab.after, '')}`, channel) || answer;
}

/** REQ-835: the FAQ entry that answers a question, chosen in plain code (no model). An entry answers it only when it clearly
 *  leads: at least half of the question's meaningful words are in the entry, it scores at least 3, and the next entry
 *  scores at least 2 less. Anything else is "not sure" and goes to staff. The answer is the entry's own text.
 *  REQ-044: those rules ARE the confidence bar, so a pick that passes them is 1. (It used to return the word cover, 0.5 to 1;
 *  Program settings auto_reply_min_confidence_bps is 90%, so almost every pick was handed to staff and no text or social reply went out.) */
export function pickAnswer(question: string, faq: FaqEntry[], channel: Channel): ModelAnswer {
  const q = new Set(words(question));
  const none: ModelAnswer = { faq: [], answer: '', confident: false, confidence: 0 };
  if (!q.size) return none;
  const scored = faq.map((e) => {
    const inQ = new Set(words(e.q)), inA = new Set(words(e.a));
    let s = 0, hit = 0;
    for (const w of q) { if (inQ.has(w)) { s += 2; hit++; } else if (inA.has(w)) { s += 1; hit++; } }
    return { e, s, cover: hit / q.size };
  }).sort((a, b) => b.s - a.s);
  const top = scored[0];
  if (!top || top.s < 3 || top.cover < 0.5 || (scored[1] && top.s - scored[1].s < 2)) return none;
  const answer = labelled(top.e.a, channel);
  if (!answer) return none;
  return { faq: [top.e.key], answer, confident: true, confidence: 1 };
}
