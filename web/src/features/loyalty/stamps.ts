// The stamp card (queue 240): one stamp per finished direct trip, 8 to a card, then a new card starts. Pure: no imports.
export const STAMPS_PER_CARD = 8;
export interface Stamps { trips: number; onCard: number; cards: number; of: number; line: string; row: string }
export function stampsOf(trips: number, per = STAMPS_PER_CARD): Stamps {
  const t = Math.max(0, Math.floor(trips || 0));
  const onCard = t === 0 ? 0 : ((t - 1) % per) + 1;
  const cards = t === 0 ? 0 : Math.floor((t - 1) / per);
  const left = per - onCard;
  const line = t === 0 ? `Your first trip earns your first stamp (0 of ${per})` : onCard === per ? `Card complete: ${per} of ${per}` : `${onCard} of ${per} stamps, ${left} to go`;
  return { trips: t, onCard, cards, of: per, line, row: '●'.repeat(onCard) + '○'.repeat(per - onCard) };
}

/** The tier as the loyalty card names it: "Gold member", and "Member" for the first tier (never "Member member"). */
export const tierMember = (name: string): string => (/member$/i.test(name) ? name : `${name} member`);
