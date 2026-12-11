// The renter's pure rules, read straight from the website's source (REQ-844: one copy of each rule): the rental
// walkthrough's steps and words, the tip chooser, the e-Transfer box's amounts and the rideshare platforms. Those files
// import nothing; metro.config.js watches their folders.
export { STAGES, walkView, type Facts, type View as WalkStep, type Walk } from '../../../../../web/src/features/walkthrough/model.ts';
export { pctLabel, tipButtonLabel, tipChoiceCents, tipPledgeWords } from '../../../../../web/src/features/money/tips.ts';
export { amountFor, coversFor, etransferParts, withTip } from '../../../../../web/src/features/money/card-pay.ts';
export { RIDESHARE_PLATFORMS, rideshareProblem, type RidesharePlatform } from '../../../../../web/src/features/rideshare/model.ts';
export { draftReview, hasInput, LIKED, LIKED_LABEL, SENTENCE_MAX, unhappy, type Liked } from '../../../../../web/src/features/reviews/draft.ts';
export { coversWords } from '../../../../../web/src/features/money/etransfer.ts';
export { minutesToClock, shortDate, torontoInstant, torontoParts } from '../../../../../web/src/lib/dates.ts';
export { REQUEST_POINTS, REQUEST_TITLE } from '../../../../../web/src/features/booking/request-copy.ts';
export { ASK } from '../../../../../web/src/features/portal/ask-prefill.ts';
export { span } from '../../../../../web/src/components/portal-ui/time.ts';
export type * from '../../../../../web/src/features/mobile-api/renter-views.ts';
export { pickupNotRecorded } from '../../../../../web/src/features/returns/claim.ts';
