// REQ-844 slice 1: the mobile API routes for sign-up, passwords, two-step and the other entry pages. Handlers: web/src/server/mobile/handlers-auth.ts.
import { bool, num, obj, oneOf, opt, str } from './shape.ts';
import { bare, get, send } from './route-def.ts';
import type { MobileSession } from './contract.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const turnstile = opt(str({ max: 4000 }));

export const AUTH_ROUTES = {
  // ---- sign-in and accounts (the website's own actions, src/server/actions/auth.ts)
  // whether email is held and texted codes work (the sign-in page opens on the method that works)
  'auth.status': get('/auth/status', 'public'),
  'auth.signUp': send('POST', '/auth/sign-up', obj({ name: str({ max: 120 }), email: str({ max: 200 }), password: str({ max: 200, trim: false }), agree: bool, turnstile }), 'public'),
  'auth.confirmAgain': send('POST', '/auth/confirm-again', obj({ email: str({ max: 200 }) }), 'public'),
  'auth.reset': send('POST', '/auth/reset', obj({ email: str({ max: 200 }), turnstile }), 'public'),
  // an email link opened in the app (/auth/callback?token_hash=&type=): the session it gives
  'auth.link': send('POST', '/auth/link', obj({ token_hash: str({ min: 10, max: 200, trim: false }), type: oneOf('invite', 'recovery', 'email', 'signup', 'magiclink') }), 'public'),
  // /update-password: the link's session (or the local stand-in's ?token=)
  'auth.password': send('POST', '/auth/password', obj({ password: str({ max: 200, trim: false }), token: opt(str({ max: 200 })) }), 'public'),
  // the phone sign-up's "How should we reach you?" (0096)
  'auth.channel': send('POST', '/auth/channel', obj({ channel: oneOf('email', 'text', 'both') })),
  // two-step sign-in: is an authenticator app set up; set one up (/two-step/setup)
  'auth.twoStepReady': get('/auth/two-step'),
  'auth.twoStepEnroll': bare('POST', '/auth/two-step/setup'),
  'auth.twoStepEnrollVerify': send('POST', '/auth/two-step/setup/verify', obj({ factor_id: str({ re: UUID, what: 'the app being set up' }), code: str({ min: 6, max: 10, what: 'The code' }) })),
  // /verify: the fingerprint of a signed document (the phone computes it; the file never leaves it)
  'verify.sha': send('POST', '/verify', obj({ sha: str({ re: /^[0-9a-f]{64}$/, what: 'the fingerprint' }) }), 'public'),
  // ---- a candidate's personal links (no account: the token is the key)
  'careers.booking': get('/careers/book/:token', 'public'),
  'careers.book': send('POST', '/careers/book/:token', obj({ slot: str({ re: UUID, what: 'the time' }) }), 'public'),
  'careers.cancel': bare('DELETE', '/careers/book/:token', 'public'),
  'careers.confirm': send('POST', '/careers/book/:token/confirm', obj({ seq: opt(num({ int: true, min: 0, max: 999_999 })) }), 'public'),
  'careers.interview': get('/careers/interview/:token', 'public'),
  'careers.interviewRenew': bare('POST', '/careers/interview/:token/renew', 'public'),
  'careers.salesOffer': get('/careers/sales-yes/:token', 'public'),
  'careers.salesYes': bare('POST', '/careers/sales-yes/:token', 'public'),
  'careers.call': get('/careers/call/:token', 'public')
} as const;

export interface CareerSlot { id: string; starts_at: string; ends_at: string; mode: 'phone' | 'video'; day: string }
export interface CareerBooking {
  first_name: string; role_title: string; remote: boolean; status: string; can_book: boolean; phone_last: string;
  booked: { slot_id: string; starts_at: string; ends_at: string; mode: 'phone' | 'video'; meet_url: string | null } | null; slots: CareerSlot[];
}
export interface CareerInterview {
  id: string; state: 'sent' | 'started' | 'submitted' | 'scored' | 'expired'; first_name: string; role_title: string; expires_at: string; consent_needed: boolean; consent_text: string;
  total: number; answered: number; next: { seq: number; kind: 'question' | 'followup'; key: string; text: string } | null; answer_seconds?: number; retakes?: number; can_renew?: boolean;
}
export interface CareerCallPeek { state: 'open' | 'early' | 'over' | 'replaced' | 'not_booked' | 'not_found'; used: boolean; first_name?: string; role_title?: string; starts_at?: string; opens_at?: string; booking_url?: string }

/** What each route of this file answers with. */
export interface AuthResponses {
  'auth.status': { capped: boolean; phone_signin: boolean; sms_ok: boolean };
  'auth.signUp': { confirm?: boolean; onRecord?: boolean; email?: string } | null;
  'auth.confirmAgain': null; 'auth.reset': null;
  'auth.link': { session: MobileSession; next: 'password' | 'home' };
  'auth.password': null; 'auth.channel': unknown;
  'auth.twoStepReady': { ready: boolean };
  'auth.twoStepEnroll': { factorId: string; secret: string; uri: string; qr: string | null };
  'auth.twoStepEnrollVerify': MobileSession;
  'verify.sha': { found: boolean; title?: string; recorded_at?: string };
  /** interview: the candidate has an open AI interview instead (the site sends them there) */
  'careers.booking': { interview: boolean; view: CareerBooking | null };
  'careers.book': { starts_at?: string; mode?: string; meet_url?: string | null; moved?: boolean }; 'careers.cancel': unknown; 'careers.confirm': { starts_at?: string };
  'careers.interview': { view: CareerInterview | null; closed: boolean }; 'careers.interviewRenew': { renewed: boolean };
  'careers.salesOffer': { first_name: string; from_role: string | null; sales_role: string; sales_summary: string | null; eligible: boolean; done: boolean; interview_state: string | null; interview_url: string | null } | null;
  'careers.salesYes': { interview_url: string | null };
  'careers.call': { peek: CareerCallPeek | null; media: boolean };
}
