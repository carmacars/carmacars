import raw from './answers.json' with { type: 'json' };
import { tidy } from '../auto-reply/faq.ts';

// REQ-1374: the one list of answers to what car owners ask. The steps on an owner's pages show the questions of that step,
// Messages and email answer from it by themselves, and the customer service agent reads the same file (answers.json).
// An answer never holds an amount, a promise beyond the signed agreement, a phone number or an email address. Pure.

export interface OwnerAnswer { key: string; steps: string[]; q: string; asks: string[]; a: string }
export const OWNER_ANSWERS = raw as OwnerAnswer[];

/** The questions of one step, at most three. */
export const forStep = (code: string): OwnerAnswer[] => OWNER_ANSWERS.filter((x) => x.steps.includes(code)).slice(0, 3);

const HELLO = String.raw`(?:(?:hi|hello|hey|good (?:morning|afternoon|evening)|salam)(?: there| team| carmacars)?[\s!.,]*)`;
const END = String.raw`(?: (?:yet|now|please|thanks|thank you))*[\s!.,?]*$`;
/** The whole message is the question, after a greeting. Anything more in it ("... my brakes failed") is for a person. */
const whole = (asks: string[]) => new RegExp(`^${HELLO}?(?:so )?(?:${asks.join('|')})${END}`, 'i');
const LIST = OWNER_ANSWERS.map((x) => ({ x, is: whole([x.q.replace(/[?.]/g, '\\$&').replace(/\\\?$/, ''), ...x.asks]) }));
/** "hi", "what do I do now?", "any update?": the owner's own next step is the answer. */
const NEXT = whole([String.raw`(?:what(?:'s| is) )?(?:my |the )?next steps?|what(?:'s| is) next|what (?:do|should) i do(?: next)?|what (?:now|else)|(?:are there |is there )?any updates?(?: on my (?:application|car))?|(?:what(?:'s| is) the )?status of my (?:application|car)|is my (?:application|car) (?:approved|accepted|ready|listed|live|done)|where are we|what are you waiting (?:for|on)|did you (?:get|receive) my (?:application|documents?)`]);
const HI = new RegExp(`^${HELLO}$`, 'i');
const plain = (text: string) => text.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();

export type OwnerReply = { kind: 'next' } | { kind: 'answer'; key: string; text: string };

/** What the site answers an owner by itself: only a message that is nothing but a question of the list. Null: a person. */
export function ownerReply(text: string): OwnerReply | null {
  const t = plain(text);
  if (HI.test(t) || NEXT.test(t)) return { kind: 'next' };
  const found = LIST.find((l) => l.is.test(t))?.x;
  return found ? { kind: 'answer', key: found.key, text: tidy(found.a) } : null;
}

/** The same for an email. The subject counts: it says nothing, it is a question of the list too, or it answers an automatic
 *  email of ours (`re`: the database checks that we sent one with this subject). A file with the email is for a person. */
export function ownerEmailReply(subject: string, text: string, files: boolean): { reply: OwnerReply; re: string | null } | null {
  // only what is surely not theirs is cut: quoted lines with their header, and a phone's own last line. Words under a quote stay.
  const said = text.replace(/\r/g, '').replace(/^On [^\n]{0,200}\b(?:\d{4}|\d{1,2}:\d{2})\b[^\n]{0,200}(?:\n[^\n]{0,80}>)?\s{0,3}wrote:[ \t]*(?=\n\s*>)/m, '').split('\n')
    .filter((l) => !/^\s*>/.test(l) && !/^\s*(?:sent from my (?:iphone|ipad|galaxy|samsung(?: galaxy)?(?: smartphone)?|android(?: device| phone)?)|get outlook for (?:ios|android))\.?\s*$/i.test(l)).join('\n');
  const reply = files ? null : ownerReply(said);
  if (!reply) return null;
  const s = plain(subject);
  const bare = s.replace(/^(?:re:\s*)+/i, '');
  if (!bare || /^(?:(?:a |quick |my )?question|help|update|my (?:car|application)|carmacars|\(?no subject\)?)[\s!.?]*$/i.test(bare) || ownerReply(bare)) return { reply, re: null };
  return bare === s ? null : { reply, re: bare };
}
