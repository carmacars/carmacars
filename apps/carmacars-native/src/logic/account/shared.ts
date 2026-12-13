// What the account and link screens share with the website (REQ-844 slice 1): the pure rules and words of each page,
// read straight from the site's source (one copy of each). Those files import nothing; metro.config.js watches their folders.
export { cardState, ledgerText, normCode } from '../../../../../web/src/features/gift-cards/model.ts';
export { ladderView, pointsWorth, redeemSteps, tierRank, type Ladder, type RewardBirthday, type RewardsState, type TierPerk } from '../../../../../web/src/features/rewards/types.ts';
export { discountRows, type SavedDiscount } from '../../../../../web/src/features/rewards/discounts.ts';
export { birthdayProblem, MONTH_OPTIONS } from '../../../../../web/src/features/rewards/occasions.ts';
export { gameLine, pointsWhere, type GamePlay, type GameState } from '../../../../../web/src/features/rewards/game-model.ts';
export { digitalView, proofWords, type DigitalCard, type IncidentDigital } from '../../../../../web/src/features/incident-cards/digital.ts';
export { coverageBlock, accidentSteps } from '../../../../../web/src/features/accident-card/model.ts';
export { draftReview, hasInput, LIKED, LIKED_LABEL, SENTENCE_MAX, unhappy, type Liked } from '../../../../../web/src/features/reviews/draft.ts';
export { claimPayload, MAX_PICKED_PHOTOS, reportNote } from '../../../../../web/src/features/returns/claim.ts';
export { groupSlots, span } from '../../../../../web/src/features/meetings/model.ts';
export { CHANNELS as REACH_CHANNELS, CHANNEL_HINT, CHANNEL_LABEL, nowWords, quietWords, whyNotWords, type Channel as ReachChannel } from '../../../../../web/src/features/phone/alerts.ts';
export { identityMode } from '../../../../../web/src/features/portal/identity.ts';
export { noTags } from '../../../../../web/src/features/portal/pref-label.ts';
export { cleanCode, formatPhone } from '../../../../../web/src/features/auth/phone.ts';
export { sameName } from '../../../../../web/src/features/signing/names.ts';
export { clearsPad } from '../../../../../web/src/features/signing/id-match.ts';
export { ADMIN_EMAIL_NOTE, BOOKING_NOTE_CODES, minutesToTime, timeToMinutes } from '../../../../../web/src/features/notifications/prefs.ts';
export { chipTone, dollars, invoiceMeta, PORTAL_WORDS, portalDetail, portalFacts, portalHeadline } from '../../../../../web/src/features/referral/model.ts';
export { PARTNER_BANK_WORDS, PARTNER_CONTACT_WORDS, type PartnerBankInput, type PartnerContactInput } from '../../../../../web/src/features/referral/partner-bank.ts';
export type { AccPartner, AccBlock, AccDoc, AccEsign, AccGiftCard, AccGuide, AccNotice, AccProfile, AccReach, AccSelf, AccSignIn, AccTerm, AccountResponses } from '../../../../../web/src/features/mobile-api/routes-account.ts';
