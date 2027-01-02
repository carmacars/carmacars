// The website's own pure rule files the booking page's counterparts use (one copy of each rule, REQ-791). They import
// nothing from packages. For the integrator: move these lines into src/shared.ts and add the folders sales, offers,
// insurers, request-history, messages and fee-evidence (handover is there already) to metro.config.js watchFolders.
export { beforeTax, convertBoxes, solveRental, toBeforeTax, totalDifference, withTax, TAX_MODE_OPTIONS, type TaxMode } from '../../../../../../web/src/features/sales/taxIncluded.ts';
export { DEPOSIT_PAY, RENTAL_PAY, describeRevision, hasMobile, lineLive, offerChannels, type LineChoices } from '../../../../../../web/src/features/offers/model.ts';
export { PICKUP_FROM_NOW, PICKUP_PASSED, pickupPassed } from '../../../../../../web/src/features/offers/pickup-passed.ts';
export { lineHelp } from '../../../../../../web/src/features/offers/help.ts';
export { claimFree, claimView, type ClaimState } from '../../../../../../web/src/features/offers/claim.ts';
export { prefillRate, rateCheck, rateLine, type SheetRate } from '../../../../../../web/src/features/insurers/rates.ts';
export { INSURER_FEES, insurerFeesPayload, insurerFeesRemoval, isInsurerFee, typedFrom, feeForDays, rateProblem } from '../../../../../../web/src/features/insurers/fees.ts';
export { balanceWords, versionLabel, type BookingVersion, type BookingVersions, type RestorePreview, type Revert } from '../../../../../../web/src/features/request-history/model.ts';
export { LATE_KEYS, LATE_LABEL, NO_CHOICE, afterReturnText, choiceAmount, choiceNeedsAdmin, choicePayload, choiceProblem, decisionText, optionDetail, type LateChoice, type LateReturn } from '../../../../../../web/src/features/handover/late-return.ts';
export { SENDERS, emailProblem, pickSender, recipientChoices, senderChoices, sentWords, type Conversation, type Recipient, type Sender } from '../../../../../../web/src/features/messages/email-choices.ts';
export { CLEAN_CHOICES, CLEAN_FEE, CLEAN_SEQ0, CLEAN_SHOTS, cleanMissing } from '../../../../../../web/src/features/fee-evidence/model.ts';
export { mergeAnswers, prefill, sourceHint, stillNeeded, type HandoverDefaults, type Part } from '../../../../../../web/src/features/field/one-screen.ts';
export { SKIP_REASON, skipPayload, skipProblem } from '../../../../../../web/src/features/handover/skip.ts';
export { reuseFuel, reuseNote } from '../../../../../../web/src/features/handover/reuse.ts';
export { depositAutoText, type DepositAuto } from '../../../../../../web/src/features/money/deposit-auto-text.ts';

// REQ-1300: the odometer checks come from the website's own rules (build once)
export { odometerDoubt } from '../../../../../../web/src/features/field/one-screen.ts';
export { RETURN_SURE, isOdometerDoubt, isReturnDoubt } from '../../../../../../web/src/features/handover/skip.ts';
export { SORT_ANGLES, compareRows, missingLine } from '../../../../../../web/src/features/handover/compare.ts';
export { angleLabel } from '../../../../../../web/src/features/handover/angles.ts';
