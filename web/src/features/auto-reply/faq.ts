// Auto-replies (release 36, migration 2110; plain code since REQ-835): the pure part. A question that came in by text, email,
// WhatsApp, Messenger or Instagram is answered only from the site's FAQ (the FAQ page's questions and answers with their
// {{tokens}} filled, and the owners' FAQ). pickAnswer chooses the entry that clearly answers it; anything it is not sure of
// goes to staff. Nothing here calls the database (server/auto-reply.ts does).

export type Channel = 'sms' | 'email' | 'chat' | 'whatsapp' | 'messenger' | 'instagram';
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
  sms: { before: 'CarmaCars automatic reply from our FAQ: ', after: ' A person from our team will follow up if you need more.' },
  other: { before: 'This is an automatic answer from the CarmaCars FAQ.\n\n', after: '\n\nIf this does not answer your question, reply and a person from our team will help you.' }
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
export const needsPerson = (text: string): boolean => PERSON_ONLY.test(text);

/** An email that must never get an automatic answer: from a robot or a list, an automatic reply, a bounce, our own address. */
export function robotEmail(h: Record<string, string>, from: string, ownDomains: string[] = ['carmacars.ca']): boolean {
  const auto = (h['auto-submitted'] ?? '').toLowerCase();
  if (auto && auto !== 'no') return true;
  if (/^(bulk|list|junk|auto_reply)$/i.test((h.precedence ?? '').trim())) return true;
  if (h['list-id'] || h['list-unsubscribe'] || h['x-autoreply'] || h['x-autorespond'] || h['x-auto-response-suppress']) return true;
  const a = from.toLowerCase();
  if (/(^|[<\s])(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce[s]?|notifications?|workspace-noreply)@/.test(a)) return true;
  // system senders by domain: Google (Workspace alerts come from *.bounces.google.com)
  if (/@([a-z0-9-]+\.)*(google\.com|googlemail\.com)>?\s*$/.test(a.trim())) return true;
  return ownDomains.some((d) => new RegExp(`@([a-z0-9-]+\\.)*${d.replace(/\./g, '\\.')}>?$`).test(a.trim()));
}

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
  const lab = AI_LABEL[channel === 'sms' ? 'sms' : 'other'];
  const max = (channel === 'sms' ? 320 : 1200) - lab.before.length - lab.after.length;
  let a = tidy(top.e.a);
  if (a.length > max) a = `${a.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
  return { faq: [top.e.key], answer: `${lab.before}${a}${lab.after}`, confident: true, confidence: 1 };
}
