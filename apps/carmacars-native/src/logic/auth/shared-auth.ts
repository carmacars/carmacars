// What the sign-in, account and candidate screens share with the website, read straight from the site's source (one
// copy of each word and rule; REQ-844). Those files import nothing (metro.config.js watches their folders).
export { AUTH } from '../../../../../web/src/features/forms/auth-words.ts';
export { CHOOSE_PORTAL, orderCards, PORTAL_ICON, portalCard, portalsFor, type PortalKey } from '../../../../../web/src/features/access/portal-list.ts';
export { CAREER } from '../../../../../web/src/features/careers/token-words.ts';
export { fmtDay, fmtSlot, MANILA, torontoDay as slotDay } from '../../../../../web/src/features/careers/model.ts';
export { clock, DEFAULT_ANSWER_SECONDS } from '../../../../../web/src/features/careers/ai-interview.ts';
export { VERIFY } from '../../../../../web/src/features/signing/verify-words.ts';
export { ALERT_CALL } from '../../../../../web/src/features/alerts/call-words.ts';
export { callNumber } from '../../../../../web/src/features/alerts/types.ts';
export { CHANNEL_HINT, CHANNEL_LABEL, CHANNELS, type Channel } from '../../../../../web/src/features/phone/alerts.ts';
export type { CareerBooking, CareerCallPeek, CareerInterview } from '../../../../../web/src/features/mobile-api/routes-auth.ts';
