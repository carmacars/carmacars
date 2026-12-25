// The website's pure helper files this area reads (no package imports in any of them). The integrator: point these at
// src/shared.ts and add the folders web/src/lib (clock.ts only), features/live, features/visitors, features/agents and
// features/demo to metro.config.js watchFolders (live-map is already watched).
export { clockTo, clockSecondsTo, dayClockTo, torontoAt, weekdayClockTo } from '../../../../../../web/src/lib/clock.ts';
export * from '../../../../../../web/src/features/live/staff.ts';
export * from '../../../../../../web/src/features/live/contact.ts';
export { DEVICE_WORDS, duration, groupByDay, outcomeOf, place, shortSource, sourceWords, type HistoryRow } from '../../../../../../web/src/features/visitors/history.ts';
export { DESK_ORDER, SOURCE_LABEL, STATUS_LABEL, STATUS_TONE, academyDone, agentSilent, bookingRefs, canUndo, deskCounts, type AgentContact, type AgentItem, type AgentOverview, type AgentRole } from '../../../../../../web/src/features/agents/model.ts';
export { changeLines, type Changes } from '../../../../../../web/src/features/agents/activity.ts';
export { DEMO_BOOKING, DEMO_STATEMENT, OWNER_STAGES, RENTER_STAGES, ownerTrack, renterTrack } from '../../../../../../web/src/features/demo/model.ts';
export { roleLabel, personPages } from '../../../../../../web/src/features/live-map/roles.ts';
export { arc, behind, mergeNow, separate, CAR_HOW, FLEET_STATUS, PRECISION_WORDS, STAGES, STAGE, TYPE, spread, isNew, photoPins, adminHref, staffHref, carLabel, celebrationText, compactMoney, failedNote, isLead, onTheRoad, reasonOf, shortAgo, spotlight, stageOf, tally, timeLine, verbOf, withoutContact,
  type Celebration, type Kpi, type LiveNow, type MapView, type Pin, type Stage } from '../../../../../../web/src/features/live-map/model.ts';
export { BASEMAP, BRAND, HIGHWAYS, HOME_BOUNDS, FRAME_MAX_ZOOM, GLYPHS, NEW_MS, NOW_MS, OSM_TILES, OWN_TILES, OWN_TILES_STATUS, REGIONS, TORONTO, frameBounds, MAX_BOUNDS, REFRESH_MS, inBounds } from '../../../../../../web/src/features/live-map/config.ts';
export type { PhoneInboxData, PhoneItem, PhoneThreadData, PhoneThreadRow, PhoneTimelineData } from '../../../../../../web/src/features/phone/client.tsx';
export { intentLine } from '../../../../../../web/src/features/intent/model.ts';
export { PEOPLE_FILTERS, colourOfPerson, countPeople, filtersFor, initials, personLabel, visiblePeople, type MapPerson, type PeopleFilter, type PeopleView } from '../../../../../../web/src/features/live-map/people.ts';
export { ROLE_WORDS, noteProblem, type CallerNote, type NotesRead } from '../../../../../../web/src/features/caller/model.ts';
// REQ-1096/1097: Lens (recordings, heat maps, Watch page): the shapes, the replay maths and the page the WebView draws
export * from '../../../../../../web/src/features/lens/client.ts';
export { stateAt, heatRadius } from '../../../../../../web/src/features/lens/model.ts';
export { webDoc } from '../../../../../../web/src/features/lens/webview.ts';
