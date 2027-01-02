// REQ-844 slice 1: what the cars list, the car page and the request form share with the website, read straight from
// the site's source (each file imports nothing, so the bundler and the unit tests read it as it is).
export { FLEET, SEATS, SORTS, TRANS } from '../../../../../web/src/features/fleet/fleet-copy.ts';
export { fleetRows, type Avail, type FleetFilters } from '../../../../../web/src/features/fleet/fleet-filter.ts';
// REQ-849 which-car quiz: the same rule (quiz.ts) and words (quiz-words.ts) as the website's FleetQuiz
export { EMPTY as QUIZ_EMPTY, fits as quizFits, score as quizScore, summary as quizSummary, type Quiz } from '../../../../../web/src/features/fleet/quiz.ts';
export { QUIZ, QUIZ_QUESTIONS } from '../../../../../web/src/features/fleet/quiz-words.ts';
export { BOOKING, CHOICE } from '../../../../../web/src/features/car/booking-copy.ts';
// REQ-1515: book by type: the words and rules of the website's form
export { fromLine, pickAsk, TYPE, TYPE_CODE, typeLine, typeProblem, type TypePrice } from '../../../../../web/src/features/booking/category.ts';
export { STEPS, WIZ } from '../../../../../web/src/features/booking/wizard-copy.ts';
export { SENT, type SentTokens } from '../../../../../web/src/features/booking/sent-copy.ts';
export { REQUEST_NEXT, REQUEST_NEXT_INSURER, REQUEST_ONE_LINE, REQUEST_POINTS, REQUEST_POINTS_INSURER, REQUEST_TITLE } from '../../../../../web/src/features/booking/request-copy.ts';
export { instantWhyNot, type BookHow } from '../../../../../web/src/features/booking/book-choice-rules.ts';
export { addDriver, removeLastDriver, stepperHint, type DriverRow } from '../../../../../web/src/features/booking/drivers-stepper.ts';
export { CAPS, parseList, pick, pushRecent, toggle, type ListName } from '../../../../../web/src/features/car-lists/store.ts';
export type { BookResponses, CardCar, DayInfo as ServerDay, PhotoFit } from '../../../../../web/src/features/mobile-api/routes-book.ts';
export { unpricedLabel, addonsFromQuery, addonsPayload, ageOn, band, noOwnerPlace, PLAN_AGE, planAges, quoteOptions, stepOfKey, type AddonChoice, type Place } from '../../../../../web/src/features/booking/request-options.ts';
export { bookingTypeFor, nonRefAllowed } from '../../../../../web/src/features/booking/nonref.ts';
export { CHANNELS, CHANNEL_HINT, CHANNEL_LABEL, type Channel } from '../../../../../web/src/features/phone/alerts.ts';
export { ADDRESS_LIMITED } from '../../../../../web/src/features/forms/address-words.ts';
export { MYREQ } from '../../../../../web/src/features/booking/my-request-copy.ts';
// the discount games of the request form (0081): the rules and layouts (rules.ts) and the words (game-copy.ts)
export { bookingIneligible, claimMemory, claimProblems, claimWait, coinFlip, cupSwaps, addSeen, deck, dieFace, handValue, isReplay, JAR_MAX, JAR_MIN, jarCookies, jarRound, jarVerdict, MYSTERY_BOXES, packCards, plinkoPath, plinkoSlots,
  PUMP_TARGET, pumpCents, pumpEnd, pumpMoney, savedWords, settle, shortScale, slotStops, slotStrip, tearProgress, TORN, wheelSlices, wheelStop, wonWords,
  type CoinSide, type GameCfg, type GameKind, type GameMemory, type HandResult, type PackCard, type PrizeWord, type PumpKnots } from '../../../../../web/src/features/games/rules.ts';
export { GAME_OFFER, GAME_WORDS, SHORT_TERMS } from '../../../../../web/src/features/games/game-copy.ts';
export { CAL, DATE_RANGE, SEARCH } from '../../../../../web/src/features/calendar/date-copy.ts';
export { formatAsTyped, GATE_WHY, gateNumber, PASS_DAYS, photoLocked, type GateKind } from '../../../../../web/src/features/phone-gate/rules.ts';
export { cleanCode } from '../../../../../web/src/features/auth/phone.ts';
// REQ-1171: the insurance companies the request form suggests for an insurance replacement (the website's datalist)
export { INSURANCE_COMPANIES } from '../../../../../web/src/features/insurers/companies.ts';
// REQ-1306: the customer tablet: its words, its quiet time, and the In person page's next steps
export { KIOSK } from '../../../../../web/src/features/kiosk/kiosk-copy.ts';
export { quiet as kioskQuiet, type Screen as KioskScreenName } from '../../../../../web/src/features/kiosk/rules.ts';
export { sentStep, startedHref, type InPersonBoard } from '../../../../../web/src/features/kiosk/board.ts';
