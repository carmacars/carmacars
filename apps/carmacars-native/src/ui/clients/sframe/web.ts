// The website's own rule files the frame counterparts use, read from web/src as src/shared.ts does (these files import
// nothing, or only their JSON step files): one copy of each rule. Integrator: these lines can move into src/shared.ts.
export { back as guideBack, baseOf, currentStep, flowsFor, onPage, pageFirst, progress, routeMatches, startFor, startRun, GUIDE_START_EVENT, type Flow, type Portal as GuidePortal, type Run, type Step } from '../../../../../../web/src/features/guide-me/engine.ts';
export { FLOWS, flowById } from '../../../../../../web/src/features/guide-me/flows.ts';
export { StuckDetector, stuckOptions, type StuckTrigger } from '../../../../../../web/src/features/help/stuck.ts';
export { topicLabel, topicsFor, type PushRole, type PushState, type Topic } from '../../../../../../web/src/features/push/topics.ts';
export { MAX_SHOTS, MAX_SHOT_BYTES, MIN_HAPPENED, SEVERITIES, type Severity } from '../../../../../../web/src/features/bug-report/logs.ts';
export { createLiveHub, type LiveHub } from '../../../../../../web/src/features/live/realtime/hub.ts';
export { createSocket, socketUrl, type WsLike } from '../../../../../../web/src/features/live/realtime/socket.ts';
export { topicsFor as liveTopicsFor, REFRESH_GAP_MS, TYPING_WAIT_MS, type LiveArea } from '../../../../../../web/src/features/live/realtime/areas.ts';
export { beatDue, nudgeDue } from '../../../../../../web/src/features/staff-clock/model.ts';
