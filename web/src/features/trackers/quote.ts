// The live quote under the tracker waitlist form (release 48): what the person pays for the cars they type, as the
// form shows it while they choose. One copy for the site (WaitlistForm.tsx) and the app (src/ui/pagesb/form.tsx, REQ-844).
// Pure, no imports: the money format is passed in. A part with bold: true is shown in bold.
export interface QuoteTier { from_cars: number; to_cars: number | null; monthly_cents: number }
export interface QuotePrices { ownerCents: number; preorderCents: number; regularCents: number; freeFirst: number; freeOpen: boolean }
export interface QuoteInput { tiers: QuoteTier[]; prices: QuotePrices; brand: string; installCents: number | null; available: boolean; cars: string; owner: boolean; want: 'preorder' | 'waitlist' }
export type QuotePart = { text: string; bold?: boolean };

/** The monthly service price per car for a number of cars (the same rule as app.tracker_monthly_cents). */
export function tierFor<T extends QuoteTier>(tiers: T[], cars: number): T | null {
  return [...tiers].sort((a, b) => b.from_cars - a.from_cars).find((t) => t.from_cars <= Math.max(1, cars)) ?? null;
}
/** The number of cars typed, 1 to 500. */
export const carsOf = (typed: string) => Math.max(1, Math.min(500, Number(typed.replace(/\D/g, '')) || 1));

export function quoteParts(x: QuoteInput, money: (cents: number) => string): QuotePart[] {
  const { prices, brand, installCents, available, owner, want } = x;
  const n = carsOf(x.cars);
  const tier = tierFor(x.tiers, n);
  const free = (c: number) => (c === 0 ? 'free' : money(c));
  const device = owner ? `The tracker is ${free(prices.ownerCents)} for ${brand} vehicle owners`
    : available ? `The tracker is ${money(prices.regularCents)}`
      : want === 'waitlist' ? `The tracker is ${free(prices.freeOpen ? 0 : prices.preorderCents)} on pre-order${prices.freeOpen ? ` for the first ${prices.freeFirst} pre-orders` : ''} and ${money(prices.regularCents)} after launch`
        : prices.freeOpen ? `The tracker is free for the first ${prices.freeFirst} pre-orders` : `The tracker is ${money(prices.preorderCents)} on pre-order`;
  const out: QuotePart[] = [{ text: `For ${n} car${n === 1 ? '' : 's'}: ` }, { text: device, bold: true }];
  if (installCents) {
    out.push({ text: '. Install: ' }, { text: money(installCents), bold: true }, { text: ' once per car' });
    if (n > 1) out.push({ text: ', ' }, { text: money(installCents * n), bold: true }, { text: ' in all' });
  }
  out.push({ text: '.' });
  if (tier) {
    out.push({ text: ' Monthly service: ' }, { text: `${money(tier.monthly_cents)} a month per car`, bold: true });
    if (n > 1) out.push({ text: ', ' }, { text: money(tier.monthly_cents * n), bold: true }, { text: ' a month in all' });
    out.push({ text: '.' });
  }
  out.push({ text: ` Before HST.${!available && want === 'preorder' && !owner ? ` A pre-ordered tracker is installed by ${brand}.` : ''}` });
  return out;
}

/** What the form says once sent, by the tier the server recorded. */
export function sentWords(tier: string | undefined, x: Pick<QuoteInput, 'prices' | 'installCents' | 'available'>, money: (cents: number) => string): { title: string; tier: string; install: string; body: string } {
  const { prices, installCents, available } = x;
  const free = (c: number) => (c === 0 ? 'free' : money(c));
  return {
    title: available ? 'Request received.' : 'You are on the list.',
    tier: tier === 'owner' ? `Vehicle owner: the tracker is ${free(prices.ownerCents)}.` : tier === 'free_preorder' ? 'Pre-order: your tracker is free.' : tier === 'paid_preorder' ? `Pre-order: your tracker is ${money(prices.preorderCents)}.` : tier === 'regular' ? `Your tracker is ${money(prices.regularCents)}.` : 'Waitlist: no price is held yet.',
    install: installCents ? ` Install: ${money(installCents)} once per car.` : '',
    body: `${available ? 'We write back with your install day.' : 'We write to you as soon as trackers arrive, in the order people joined. Nothing is charged today.'} A confirmation is on its way to your email.`
  };
}
