// What the app shares with the website, read straight from the site's source (one copy of each rule):
//   the mobile API's contract and its request shapes   web/src/features/mobile-api
//   one model name per car family ("C-Class", not "C300")   web/src/features/vin/model-family.ts
//   the angles of a check-in and the odometer, fuel and selfie reading   web/src/features/handover
//   notification preferences: the page's words and sums (r48)   web/src/features/notifications/prefs.ts
//   the live map: Location on the live map, its words and the good-fix rule (r48)   web/src/features/live-map/people.ts
//   the design tokens (colours, corners, spaces, type sizes; REQ-844)   web/src/features/design/tokens.ts
//   phone numbers and emails staff may not send (REQ-613, REQ-1072)   web/src/features/contact-guard/contact-leaks.ts
//   the tire size check and tire kinds of a car added (REQ-892)   web/src/features/app-words/owner-apply.ts
// Those files import nothing, so the bundler (metro.config.js), TypeScript and the unit tests all read them as they are.
export * from '../../../web/src/features/mobile-api/contract.ts';
export { parse, ShapeError, type Shape } from '../../../web/src/features/mobile-api/shape.ts';
export { familyTree, modelFamily } from '../../../web/src/features/vin/model-family.ts';
export { ANGLES, angleLabel } from '../../../web/src/features/handover/angles.ts';
// REQ-955 (7591): the guided check-in's steps, for the Admin's editor in the app   web/src/features/handover/steps.ts
export { MAX_STEPS, newStepKey, OUTLINES, STANDARD_STEPS, stepsOf, stepsProblem, type GuidedStep, type Outline } from '../../../web/src/features/handover/steps.ts';
export { TIRE_SEASONS, tireSizeProblem } from '../../../web/src/features/app-words/owner-apply.ts';
export { FUEL_EIGHTHS, emptyReading, fuelWords, readingPayload, readingPhotos, readingProblem, readingValues, selfieLive, type ReadingState } from '../../../web/src/features/handover/reading.ts';
export { applyChange, BOOKING_NOTE, bookingNote, CADENCES, CHANNELS, channelNote, clockWords, summaryLine, type Cadence, type Channel, type PrefChange, type PrefState, type PrefType } from '../../../web/src/features/notifications/prefs.ts';
export { goodFix, REPORT_MS, STATE_MS, stateLine, type MyLocation } from '../../../web/src/features/live-map/people.ts';
// REQ-1427: the word a button says once it has worked ("Save": "Saved")   web/src/portable/motion/feedback.ts
export { doneWord } from '../../../web/src/portable/motion/feedback.ts';
// REQ-1444: the one rule of every drop-down's search   web/src/lib/search-words.ts
export { SEARCH_OVER, searchHit } from '../../../web/src/lib/search-words.ts';
export { linkChannel } from '../../../web/src/features/money/link-channel.ts';
export { BUTTON, CAR_DRIVE, LAUNCH, LOADER, PAGE_ENTER, TYPE, COLOR, FONT_SIZE, FONTS, gutterAt, LAYOUT, LINE_HEIGHT, MOTION_MS, RADIUS, SPACE } from '../../../web/src/features/design/tokens.ts';
export { MARK_SVG } from '../../../web/src/features/design/mark.ts';
export { LOGO_PATHS, LOGO_VIEWBOX } from '../../../web/src/features/home/logo-paths.ts';
// the Admin menu (REQ-842 slice 2): the website's own groups, sections and page groups   web/src/features/admin/nav-groups.ts, hubs.ts
export { GROUPS as ADMIN_GROUPS, type NavGroup, type NavLink } from '../../../web/src/features/admin/nav-groups.ts';
export { ADMIN_HUBS, ADMIN_SECTIONS, placeOf, sectionItems, type Hub, type HubTab, type Section, type SectionItem } from '../../../web/src/features/admin/hubs.ts';
export { currentLink } from '../../../web/src/features/admin/current-link.ts';
// REQ-844 slice 3: the staff top bar's most used pages are the app's staff tabs (web/src/features/top-bar/links.ts)
export { STAFF_TOP, staffTop, type TopLink } from '../../../web/src/features/top-bar/links.ts';
// REQ-844: the extra photos' order (web/src/features/listing/extra-order.ts)
export { EXTRA_SHOTS, isExtra, moveItem } from '../../../web/src/features/listing/extra-order.ts';
export * from '../../../web/src/features/site-pages/nav.ts';
export { GROUP_LABEL, rankItems, type Item as SearchItem } from '../../../web/src/features/search/index-items.ts';
export { aiWriting, bookAsk, CARD, cardPrice, CHAT, chatStatus, contactAsk, datesAsk, typeAsk, withoutCarLines, type ChatCard, type ChatConv, type ChatMsg, type ChatUiShown } from '../../../web/src/features/live/chat-words.ts';
// REQ-982: Messages, the same list, thread, reply and tick rules as the website   web/src/features/messenger/model.ts
export * as Msg from '../../../web/src/features/messenger/model.ts';
// REQ-984: the short menus of the renter and owner portals and what moved to their account menu
export { RENTER_MENU, RENTER_MORE } from '../../../web/src/features/portal/menu.ts';
export { OWNER_MENU, OWNER_MORE } from '../../../web/src/features/owner/menu.ts';
export { DRIVE_MS } from '../../../web/src/lib/card-photos-model.ts';
// REQ-1002: the pull to refresh backdrop and the car on each pull (web/src/features/pull-refresh/cars.ts)
export { BAND, carWidth, carX, nextCar, type PullCar } from '../../../web/src/features/pull-refresh/cars.ts';
// REQ-1003: the Admin's quick switcher, the same demo accounts as the website's "Preview as" (web/src/features/view-as/demo.ts)
export { DEMOS, previewLine, type Demo, type DemoKey } from '../../../web/src/features/view-as/demo.ts';
// REQ-1047: the licence and selfie photo size and the upload with a progress bar (web/src/features/uploads)
export { ID_TARGET_BYTES } from '../../../web/src/features/uploads/formats.ts';
export { putWithProgress } from '../../../web/src/features/uploads/put-progress.ts';
export { contactLeaks, hasContact, setCompanyPhones } from '../../../web/src/features/contact-guard/contact-leaks.ts';


// the staff car search and the car filter (REQ-1078, REQ-1356)   web/src/features/car-picker/model.ts
export { CAR_FILTER_ROWS, CAR_PARAMS, carChosen, carFacets, carPasses, carRefs, carsOf, filterCars, NO_CAR_CHOICE, readCarChoice, withCarChoice, type CarChoice, type CarFacts } from '../../../web/src/features/car-picker/model.ts';
export { isWords, wordFacts, wordsRef } from '../../../web/src/features/car-picker/typed.ts';
// REQ-1123: the widgets' card and the trip's Live Activity
export { liveProps } from '../../../web/src/features/glance/model.ts';
export type { GlanceBoard, GlanceCar, GlanceCard, GlanceFace, GlanceNext, GlanceStat, GlanceTrip, GlanceView, GlanceWork, LiveKind } from '../../../web/src/features/glance/model.ts';
// REQ-1190: what a spoken quote holds   web/src/features/dictation/extract.ts
export { extractSpoken, spokenFinds, type Spoken } from '../../../web/src/features/dictation/extract.ts';
// REQ-1361: Going out today, its groups and what a car still needs   web/src/features/bookings-now/today.ts
export { todayGroups, todayNeeds, type Today, type TodayRow } from '../../../web/src/features/bookings-now/today.ts';
export { expenseFinds, invoiceFinds, noticeFinds, putLines, spokenExpense, spokenInvoice, spokenNotice, type SpokenInvoice, type SpokenNotice } from '../../../web/src/features/dictation/extract-forms.ts';
