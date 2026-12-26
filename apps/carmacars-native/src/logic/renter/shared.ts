// The renter's pure rules, read straight from the website's source (REQ-844: one copy of each rule): the rental
// walkthrough's steps and words, the tip chooser, the e-Transfer box's amounts and the rideshare platforms. Those files
// import nothing; metro.config.js watches their folders.
export { STAGES, walkView, type Facts, type View as WalkStep, type Walk } from '../../../../../web/src/features/walkthrough/model.ts';
export { pctLabel, tipButtonLabel, tipChoiceCents, tipPledgeWords } from '../../../../../web/src/features/money/tips.ts';
export { amountFor, coversFor, etransferParts, withTip } from '../../../../../web/src/features/money/card-pay.ts';
export { RIDESHARE_PLATFORMS, rideshareProblem, type RidesharePlatform } from '../../../../../web/src/features/rideshare/model.ts';
export { draftReview, hasInput, LIKED, LIKED_LABEL, SENTENCE_MAX, unhappy, type Liked } from '../../../../../web/src/features/reviews/draft.ts';
export { coversWords } from '../../../../../web/src/features/money/etransfer.ts';
export { clock, minutesToClock, shortDate, timeSlots, torontoInstant, torontoParts } from '../../../../../web/src/lib/dates.ts';
export { REQUEST_POINTS, REQUEST_POINTS_INSURER, REQUEST_TITLE } from '../../../../../web/src/features/booking/request-copy.ts';
// REQ-1420: Book right away, the final step of a request: its words and when the pop-up shows
export { BOOK_NOW, bookNowWords, itemLabel, itemState, popupDue, popupKey, type InstantPath } from '../../../../../web/src/features/booking/book-now.ts';
export { ASK } from '../../../../../web/src/features/portal/ask-prefill.ts';
export { span } from '../../../../../web/src/components/portal-ui/time.ts';
export type * from '../../../../../web/src/features/mobile-api/renter-views.ts';
export { pickupNotRecorded } from '../../../../../web/src/features/returns/claim.ts';
export { calendarEvents, googleLink, icsOf, outlookLink, type CalendarEvent } from '../../../../../web/src/features/portal/booking-ics.ts';
export { ISSUERS, checkDetails, detailFields, detailPayload, type DetailField } from '../../../../../web/src/features/portal/renter-details.ts';
export { INSURANCE_COMPANIES, OTHER_INSURER_LABEL, matchInsurer } from '../../../../../web/src/features/insurers/companies.ts';
export { PLAN_COVERS } from '../../../../../web/src/features/protection/plan-covers.ts';
export { CARD_ACK, OPCF_ACK, coverageChoiceProblem } from '../../../../../web/src/features/protection/rules.ts';
export { BLOCKED_TEXT, applicable, giftLine } from '../../../../../web/src/features/gift-cards/model.ts';
export { verifySteps } from '../../../../../web/src/features/portal/verify-steps.ts';
export { cardName, coverageLimitLines, searchCards, type CardRow } from '../../../../../web/src/features/coverage/cards.ts';
export type { CardProductCheck, RenterCoverage } from '../../../../../web/src/features/coverage/types.ts';
// the site's own date and money words: "Fri, Dec 18, 2026, 10:00 a.m." and "$0.00" (money with { cents: true })
export { whenTo } from '../../../../../web/src/lib/clock.ts';
export { money as moneyOf } from '../../../../../web/src/lib/format.ts';
export { clock12, timeOptions } from '../../../../../web/src/lib/date-input.ts';
