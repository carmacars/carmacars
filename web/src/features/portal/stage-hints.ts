// The booking's stages as tracker steps, with what each step means (r40, r50 hotfix 2). Pure: the site's StepTracker and the
// mobile API's booking view (src/server/mobile/renter-views.ts) read the same words.
import type { Stage } from './next-action.ts';
export type { Stage };
export interface StageStep { key: string; label: string; state: Stage['state']; hint: string | null; href: string | null; cta: string | null; yours: boolean }

const HINT: Record<string, string> = {
  offer: 'We check the car and the dates and send you an offer with the price. You approve it in one tap.',
  'sign-pay': 'Sign the rental agreement and pay before pickup: your booking is then confirmed.',
  verify: 'Your licence photos and selfie, and your proof of insurance (or our protection plan).',
  pickup: 'Bring your original licence, and your card if you paid by card. The walk-around of the car takes about 10 minutes.',
  return: 'Bring it back on time with the same fuel or charge. The return photos take a minute.',
  statement: 'Your final statement: the deposit released and every charge explained.'
};

/** The booking's stages as tracker steps (pure). */
export function stageMilestones(stages: Stage[]): StageStep[] {
  return stages.map((s) => ({ key: s.key, label: s.label, state: s.state, hint: HINT[s.key] ?? null, href: s.href ?? null, cta: s.href ? 'Do it now' : null, yours: s.yours }));
}

