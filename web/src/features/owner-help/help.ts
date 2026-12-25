import raw from './answers.json' with { type: 'json' };
import { pickAnswer, tidy, type FaqEntry } from '../auto-reply/faq.ts';

// REQ-1374: the one list of answers to what car owners ask. The steps on an owner's pages show the questions of that step,
// Messages and email answer from it by themselves, and the customer service agent reads the same file (answers.json).
// An answer never holds an amount, a promise beyond the signed agreement, a phone number or an email address. Pure.

export interface OwnerAnswer { key: string; steps: string[]; q: string; words: string; a: string }
export const OWNER_ANSWERS = raw as OwnerAnswer[];

/** The questions of one step, at most three. */
export const forStep = (code: string): OwnerAnswer[] => OWNER_ANSWERS.filter((x) => x.steps.includes(code)).slice(0, 3);

/** Money already theirs, a problem or a dispute: always a person. */
const PERSON = /\b(complain\w*|complaint\w*|scam\w*|lawyer|legal action|sue|angry|upset|refund\w*|dispute\w*|wrong|mistake|error|missing|late|didn'?t|haven'?t|not (?:been )?(?:paid|received)|where(?:'s| is) my (?:pay\w*|money|car)|how much (?:did|have|will|do) i|my (?:statement|balance|invoice)|accident|crash\w*|damag\w*|stolen|ticket\w*|toll\w*|cancel (?:my )?(?:agreement|contract)|refus\w*|declin\w*|never|charged|twice|sold|(?:call|phone|text|ring) me|speak (?:to|with)|talk (?:to|with)|(?:a|real) person|someone|stop (?:emailing|texting|contacting|calling))\b/i;
/** The two that share too few words with their question to be found by words alone. */
const PAYDAY = /\b(when|how)\b.{0,30}\b(paid|payday|pay ?outs?|my money)\b/i;
/** "hi", "what do I do now?", "any update?": the owner's own next step is the answer. */
const NEXT = /^(hi|hello|hey|good (?:morning|afternoon|evening)|salam)(?: there| team| carmacars)?[\s!.,]*$|\b(next step|what(?:'s| is) next|what (?:do|should) i do (?:now|next)|what (?:now|else)|any updates?|status of my (?:application|car)|is my (?:application|car) (?:approved|accepted|ready|listed|live|done)|where are we|what are you waiting (?:for|on)|did you (?:get|receive) my (?:application|documents?))\b/i;

export type OwnerReply = { kind: 'next' } | { kind: 'answer'; key: string; text: string };

/** What the site answers an owner by itself, or null when a person should. Several questions in one message go to a person. */
export function ownerReply(text: string): OwnerReply | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || t.length > 600 || PERSON.test(t) || (t.match(/\?/g) ?? []).length > 1) return null;
  if (NEXT.test(t)) return { kind: 'next' };
  if (PAYDAY.test(t)) return { kind: 'answer', key: 'payday', text: tidy(OWNER_ANSWERS.find((x) => x.key === 'payday')!.a) };
  const entries: FaqEntry[] = OWNER_ANSWERS.map((x) => ({ key: x.key, q: `${x.q} ${x.words}`, a: '' }));
  const hit = pickAnswer(t, entries, 'chat');
  const found = hit.confident ? OWNER_ANSWERS.find((x) => x.key === hit.faq[0]) : undefined;
  return found ? { kind: 'answer', key: found.key, text: tidy(found.a) } : null;
}
