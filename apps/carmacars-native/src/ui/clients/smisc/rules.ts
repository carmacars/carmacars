// The website's rules this area draws with, read from the website's own files. What stays here differs from the website's.
export { type PrizeWord, wheelSlices, wheelStop, plinkoSlots, plinkoPath, handValue, deck, type HandResult, settle, cupSwaps, shortScale, type PackCard, packCards, tearProgress, TORN, slotStrip, slotStops, dieFace, type CoinSide, coinFlip, MYSTERY_BOXES, type JarRound, jarRound, jarVerdict, jarCookies, PUMP_TARGET, pumpMoney } from '../../../../../../web/src/features/games/rules.ts';
import { type CoverageKind, type CardFilter } from '../../../../../../web/src/features/coverage/cards.ts';
export { COVERAGE_LABEL, COVERAGE_HINT, checkedOn, type ValueFilter, NO_FILTER } from '../../../../../../web/src/features/coverage/cards.ts';
export { type CoverageKind, type CardFilter };
export { type PulsePlace, type EventKind, type PulseEvent, KIND, ago, type Pulse, bars, topLocations } from '../../../../../../web/src/features/pulse/model.ts';
import { type Channel, type WhyNot } from '../../../../../../web/src/features/phone/alerts.ts';
export { CHANNELS, CHANNEL_LABEL, CHANNEL_HINT, quietWords } from '../../../../../../web/src/features/phone/alerts.ts';
export { type Channel, type WhyNot };
export { waitWords } from '../../../../../../web/src/components/portal-ui/time.ts';

// ---------------------------------------------------------------- web/src/features/games/rules.ts (the layouts)

/** 7358 (REQ-1250): the cookie jar. A jar holds JAR_MIN to JAR_MAX cookies; the player picks one of three guesses, one of
 *  them right. Like the coin and the dice it is for show: whatever the guess, the prize is the one the database drew. */
export const JAR_MIN = 24, JAR_MAX = 96;

// ---------------------------------------------------------------- web/src/features/rewards/game-model.ts
export { gameLine, pointsWhere, PRACTICE, practicePlay, type GamePlay, type GamePortal, type GameState } from '../../../../../../web/src/features/rewards/game-model.ts';

// ---------------------------------------------------------------- web/src/features/coverage/cards.ts (the list's part)
export interface CardRow {
  id: string; country: 'CA' | 'US'; issuer: string; card: string; coverage: CoverageKind;
  max_msrp_cents: number | null; value_note: string | null; max_days: number | null;
  exclusions: string; conditions: string; car_sharing: string | null; note: string | null;
  guide_url: string | null; source_url: string | null; issuer_checked: boolean; last_checked: string; sort_order: number; is_active: boolean;
}
const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString('en-CA')}`;
export function valueLimit(c: Pick<CardRow, 'max_msrp_cents' | 'value_note' | 'coverage'>): string {
  if (c.coverage === 'none') return 'None';
  if (c.max_msrp_cents) return `${dollars(c.max_msrp_cents)} MSRP`;
  return c.value_note ? c.value_note : 'Not stated';
}
export const daysLimit = (c: Pick<CardRow, 'max_days' | 'coverage'>) => (c.coverage === 'none' ? 'None' : c.max_days ? `${c.max_days} days` : 'Not stated');
export function filterCards(rows: CardRow[], f: CardFilter): CardRow[] {
  const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const min = f.value === 'any' ? 0 : Number(f.value) * 100;
  return rows.filter((c) => {
    if (f.country !== 'all' && c.country !== f.country) return false;
    if (f.primary && c.coverage !== 'primary') return false;
    if (min && (c.coverage === 'none' || !c.max_msrp_cents || c.max_msrp_cents < min)) return false;
    if (!words.length) return true;
    const hay = `${c.issuer} ${c.card} ${c.exclusions} ${c.note ?? ''} ${c.value_note ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// ---------------------------------------------------------------- web/src/features/phone/alerts.ts (the channel words)
export interface Reach {
  user_id: string | null; chosen: Channel | null; default: Channel; wanted: Channel; channel: Channel;
  email: string | null; phone: string | null; country: string | null; textable: boolean; why_not: WhyNot | null; opted_out_at: string | null;
  our_number?: string | null; quiet_from?: number; quiet_until?: number; quiet?: boolean; enabled?: boolean;
}
export function whyNotWords(why: WhyNot | null | undefined, our?: string | null): string | null {
  switch (why) {
    case 'no_verified_phone': return 'Verify your mobile number to get texts. Until then we email you.';
    case 'opted_out': return `You replied STOP, so texts are off. Text START to ${our ?? 'our number'} to turn them back on. Until then we email you.`;
    case 'us_waiting': return 'Texts to US numbers are not available yet. We email you for now.';
    case 'not_canada': return 'We text Canadian and US mobile numbers only. We email you.';
    case 'off': return 'Texts are not available right now. We email you.';
    default: return null;
  }
}
export function nowWords(r: Pick<Reach, 'channel' | 'wanted' | 'email'>): string {
  if (r.channel === 'text') return r.wanted === 'email' ? 'You have no email on file, so we text you.' : 'We text you. Documents are still emailed when you add an email.';
  if (r.channel === 'both') return 'We text and email you.';
  return 'We email you.';
}

