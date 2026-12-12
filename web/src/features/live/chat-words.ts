// The live chat's words and its two rules (what the status line says, when to ask for contact details). One copy, read
// by the website's chat (ChatWidget.tsx) and the app's chat screen (apps/carmacars-native/app/chat.tsx, REQ-844). Pure.
import { aiWriting, NO_REPLY_NOTICE } from './ai-writing.ts';

export { aiWriting, NO_REPLY_NOTICE };
export const CHAT = {
  title: 'Chat with CarmaCars', hello: 'Hi! Ask about a car, your dates, prices or how booking works.', placeholder: 'Write a message',
  person: 'Talk to a person', askFirst: 'Type your question and I will answer at once. If I cannot, a person picks it up.', end: 'End chat', fresh: 'Start a new chat', send: 'Send',
  offer: 'Want a reply by email or text if you leave?', contactLead: 'Leave an email or phone number and we can reply even after you close this chat.',
  transcript: 'Email me a copy of this chat', sendDetails: 'Send my details', notNow: 'Not now', needContact: 'Give an email or a phone number.',
  limited: 'Too many chats from this browser. Try again later or call us.', unavailable: 'The chat is not available right now. Call or email us.',
  writing: 'The CarmaCars assistant is writing a reply', typing: (agent: string | null | undefined) => `${agent ?? 'CarmaCars'} is typing`
} as const;
export type ChatStatus = 'ai' | 'waiting' | 'human' | 'closed';
export interface ChatConv { status: ChatStatus; offline?: boolean; has_contact?: boolean; agent?: string | null; token: string }
export interface ChatMsg { sender: 'visitor' | 'ai' | 'staff' | 'system'; body: string; at: string; pending?: boolean }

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
  const ask = must || (canOffer && opened);
  return { ask, offer: canOffer && !ask, must };
}

/** REQ-1095: has the visitor asked anything yet? "Talk to a person" before that stays with the assistant (api/chat person). */
export const hasVisitorMessage = (msgs: Array<{ sender: string }>): boolean => msgs.some((m) => m.sender === 'visitor' || m.sender === 'renter');
