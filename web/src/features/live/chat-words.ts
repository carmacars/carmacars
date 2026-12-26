// The live chat's words and its two rules (what the status line says, when to ask for contact details). One copy, read
// by the website's chat (ChatWidget.tsx) and the app's chat screen (apps/carmacars-native/app/chat.tsx, REQ-844). Pure.
import { aiWriting, NO_REPLY_NOTICE } from './ai-writing.ts';

export { aiWriting, NO_REPLY_NOTICE };
// REQ-1429: the cards and buttons under an answer, the same words on the website and in the app
export { bookAsk, CARD, cardPrice, datesAsk, typeAsk, withoutCarLines, type ChatCard, type ChatUiShown } from '../chat/ui.ts';
export const CHAT = {
  title: 'Chat with CarmaCars', hello: 'Hi! Ask about a car, your dates, prices or how booking works.', placeholder: 'Write a message',
  person: 'Talk to a person', personAgain: 'Still need a person', end: 'End chat', fresh: 'Start a new chat', send: 'Send',
  sheetTitle: 'Where can we reach you?', sheetClose: 'Close',
  offer: 'Want a reply by email or text if you leave?', contactLead: 'Leave an email or phone number and we can reply even after you close this chat.',
  transcript: 'Email me a copy of this chat', sendDetails: 'Send my details', notNow: 'Not now', needContact: 'Give an email or a phone number.',
  limited: 'Too many chats from this browser. Try again later or call us.', unavailable: 'The chat is not available right now. Call or email us.',
  writing: 'The CarmaCars assistant is writing a reply', typing: (agent: string | null | undefined) => `${agent ?? 'CarmaCars'} is typing`
} as const;
/** REQ-1158: ends the assistant's try before a person ("Talk to a person" asks the assistant first). The next tap goes to a person. */
export const PERSON_TAIL = 'If that does not solve it, tap Talk to a person again and a team member will take over.';
/** REQ-1145: ends the site's own answer in a chat that still waits for a person. */
export const WAITING_TAIL = 'A team member will still get back to you.';
export type ChatStatus = 'ai' | 'waiting' | 'human' | 'closed';
export interface ChatConv { status: ChatStatus; offline?: boolean; has_contact?: boolean; agent?: string | null; token: string }
export interface ChatMsg { sender: 'visitor' | 'ai' | 'staff' | 'system'; body: string; at: string; pending?: boolean; ui?: import('../chat/ui.ts').ChatUiShown }

/** The line under the chat's title. */
export function chatStatus(conv: ChatConv | null): string {
  return !conv ? 'Our assistant answers right away. Ask for a person any time.'
    : conv.status === 'human' ? `${conv.agent ?? 'A team member'} from CarmaCars is here`
    : conv.status === 'waiting' ? (conv.offline ? 'Our team is away. Leave your details below.' : 'A person will reply shortly')
    : conv.status === 'closed' ? 'This chat has ended' : 'The CarmaCars assistant. Ask for a person any time.';
}

/** REQ-830: the contact prompt never shows right after the first message. It waits until the visitor got an answer from the
 *  assistant or a person (a one-line bar they can dismiss); the form opens only when they tap it, or at once when we must
 *  have it (the team is away, or nobody answered for 5 minutes). */
export function contactAsk(conv: ChatConv | null, msgs: ChatMsg[], skipped: string | null, opened: boolean): { ask: boolean; offer: boolean; must: boolean } {
  const needContact = !!conv && conv.status === 'waiting' && !!conv.offline && !conv.has_contact;
  const must = !!conv && conv.status !== 'closed' && !conv.has_contact && (needContact || msgs.some((m) => m.sender === 'system' && m.body.startsWith(NO_REPLY_NOTICE)));
  const canOffer = !!conv && conv.status !== 'closed' && !conv.has_contact && skipped !== conv.token && msgs.some((m) => m.sender === 'visitor') && msgs.some((m) => m.sender === 'ai' || m.sender === 'staff');
  // a chat waiting for a person (a callback, "talk to a person") opens the sheet for a number, once per chat; "Not now" closes it
  const open = !!conv && conv.status !== 'closed' && !conv.has_contact;
  const ask = must || (open && opened) || (open && conv!.status === 'waiting' && skipped !== conv!.token);
  return { ask, offer: canOffer && !ask, must };
}
