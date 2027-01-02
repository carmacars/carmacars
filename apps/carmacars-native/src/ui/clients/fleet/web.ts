// The pure helper files of the website that the fleet counterparts read (one copy of each rule). They import nothing from
// packages. The bundler needs these folders of web/src/features watched (see the report): offers, sales, partner,
// checkins, onboarding, old-photos, uploads, field-portal, vin, turo (and web/src/lib/clock.ts).
export { PICKUP_PASSED, pickupPassed } from '../../../../../../web/src/features/offers/pickup-passed.ts';
export { lineHelp } from '../../../../../../web/src/features/offers/help.ts';
export { COVERAGE, DEPOSIT_PAY, PLACES, RENTAL_LINE, RENTAL_PAY, daysBetween, droppedByPrice, firstName, feeTableRows, hasMobile, lineKey, liveFees, PLAN_LINE_TYPES, missing, missingFields, offerChannels, offerChoices, offerPayload, periodShares, typedRental,
  type MissingField, type OfferForm, type OfferLead, type PlaceKind, type Role } from '../../../../../../web/src/features/offers/model.ts';
export { beforeTax, convertTyped, discountOrder, discountWords, hstOf, linesBeforeTax, newMemo, shownAmount, totalDifference, totalSendable, totalState, totalWords, TAX_MODE_OPTIONS, type TaxMode, type TotalState } from '../../../../../../web/src/features/sales/taxIncluded.ts';
export { partnerSteps, type PartnerCheck } from '../../../../../../web/src/features/partner/supply.ts';
export { CHECKIN_ANGLES, issuesOf, missingAngles, serviceWords, type NextService, type Photo } from '../../../../../../web/src/features/checkins/model.ts';
export { PREP_ITEMS, clockText, jobText } from '../../../../../../web/src/features/field-portal/model.ts';
export { VIN_LIST_MAX, parseVinList } from '../../../../../../web/src/features/onboarding/vin-list.ts';
export { groupByTime, retryDelay } from '../../../../../../web/src/features/old-photos/group.ts';
export { captureInstant, captureTime } from '../../../../../../web/src/features/old-photos/exif.ts';
export { actionWords, checkWords, flagPills, pickerGps, readyForAll, type Option, type Suggestion } from '../../../../../../web/src/features/old-photos/catchup.ts';
export { RETURN_SURE, isReturnDoubt } from '../../../../../../web/src/features/handover/skip.ts';
export { FUEL_EIGHTHS, eighthsToPct } from '../../../../../../web/src/features/handover/reading.ts';
export type { Viewer } from '../../../../../../web/src/features/onboarding/steps.ts';
export { addressWords, licenceWords, profileFlags, type ProfileDriver, type RenterProfile } from '../../../../../../web/src/features/booking/profile-words.ts';
export { ownerChoiceInitial, ownerChoicePayload, VISIBILITY, type OwnerDefaults, type OwnerChoiceValue } from '../../../../../../web/src/features/supply/owner-choice.ts';
export { readMessage, type VinRead } from '../../../../../../web/src/features/vin/vin-read.ts';
export { torontoToUtc } from '../../../../../../web/src/features/turo/email.ts';
export { TAX_MODE_KEY } from '../../../../../../web/src/features/sales/taxIncluded.ts';
export { callPlan, e164, prettyNumber, telHref } from '../../../../../../web/src/features/phone/quo-links.ts';
export { callView, checkMyNumber, type CallAnswer, type CallView } from '../../../../../../web/src/features/phone/my-number.ts';
export { ourPlace } from '../../../../../../web/src/features/portal/our-place.ts';
