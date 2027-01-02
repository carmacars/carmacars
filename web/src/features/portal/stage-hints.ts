// The booking's stages as tracker steps, with what each step means (r40, r50 hotfix 2). Pure: the site's StepTracker and the
// mobile API's booking view (src/server/mobile/renter-views.ts) read the same words.
import type { Stage } from './next-action.ts';
export type { Stage };
export interface StageStep { key: string; label: string; state: Stage['state']; hint: string | null; href: string | null; cta: string | null; yours: boolean }

const HINT: Record<string, string> = {
  offer: 'We check the car and the dates and send you an offer with the price. You approve it in one tap.',
  'sign-pay': 'Your booking is confirmed once the agreement is signed and paid.',
  verify: 'Your licence photos and selfie, and your proof of insurance (or our protection plan).',
  pickup: 'Bring your original licence, and your card if you paid by card. The walk-around of the car takes about 10 minutes.',
  return: 'Bring it back on time with the same fuel or charge. The return photos take a minute.',
  statement: 'Your final statement: the deposit released and every charge explained.'
};

/** The same page, whatever the part of it a link points at. */
export const samePage = (a: string, b?: string | null): boolean => !!b && a.split(/[?#]/)[0] === b.split(/[?#]/)[0];

/** The booking's stages as tracker steps (pure). */
export function stageMilestones(stages: Stage[], shown?: string | null): StageStep[] {
  // REQ-1430: an offer already sent is not "we send you one", and the button "Do this next" shows is not repeated
  return stages.map((s) => ({ key: s.key, label: s.label, state: s.state, hint: s.key === 'offer' && s.yours && s.href ? 'Review the offer and approve it.' : HINT[s.key] ?? null,
    href: s.href ?? null, cta: s.href && !samePage(s.href, shown) ? 'Do it now' : null, yours: s.yours }));
}

