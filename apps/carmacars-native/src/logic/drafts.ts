// REQ-1359: what is typed and not sent yet is kept on the phone (use-kept.ts, book/draft.ts, public.tsx) for the person who
// typed it: a session that runs out and the same person signing in again keep it; signing out, or another person, clears it.
export const isDraft = (name: string): boolean => /^(kept-.+|request-draft|contact-draft)\.json$/.test(name);
/** Whose answers are on the phone now, and whether the ones there must go first. Nobody signed in leaves them as they are. */
export const draftsFor = (kept: string | null, now: string | null): { who: string | null; clear: boolean } =>
  now ? { who: now, clear: !!kept && kept !== now } : { who: kept, clear: false };
