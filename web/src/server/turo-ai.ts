import type { Scored } from '@/features/turo/match';

/** The best guesses as the database keeps them. */
export const guesses = (c: Scored[]) => c.slice(0, 6).map((x) => ({ vehicle_id: x.vehicle_id, score: x.score, why: x.why.slice(0, 8) }));
