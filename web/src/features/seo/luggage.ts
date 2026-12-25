// REQ-678: the luggage fit tool's arithmetic (pure; the unit test runs it in Node). A bag's volume is its box (length x width x
// height); the bags fit when their total is not more than the car's luggage space. The presets are Air Canada's published size
// limits: personal item 43 x 33 x 16 cm, standard carry-on 55 x 40 x 23 cm, and a checked bag of 158 linear cm, here at the
// carry-on's proportions (78 x 52 x 28 cm, 158 cm in all).
export interface Bag { label: string; l: number; w: number; h: number; n: number; source: string | null }

const AC = 'https://www.aircanada.com/ca/en/aco/home/plan/baggage.html';
export const BAG_PRESETS: Bag[] = [
  { label: 'Personal item', l: 43, w: 33, h: 16, n: 0, source: AC },
  { label: 'Carry-on bag', l: 55, w: 40, h: 23, n: 0, source: AC },
  { label: 'Checked suitcase', l: 78, w: 52, h: 28, n: 0, source: AC }
];

export const bagLitres = (b: Pick<Bag, 'l' | 'w' | 'h'>) => (b.l * b.w * b.h) / 1000;

export function bagsFit(bags: Bag[], carLitres: number): { litres: number; share: number; fits: boolean } {
  const total = bags.reduce((a, b) => a + bagLitres(b) * Math.max(0, b.n), 0);
  const litres = Math.round(total);
  return { litres, share: carLitres > 0 ? Math.round((100 * total) / carLitres) : 0, fits: carLitres > 0 && total <= carLitres };
}

/** The fit tool's words (LuggageFit.tsx on the website, the app's luggage card; REQ-844). */
export const LUGGAGE_WORDS = {
  less: (label: string) => `One less: ${label}`,
  more: (label: string) => `One more: ${label}`,
  own: 'Your own bag, in cm',
  dims: { l: 'Length', w: 'Width', h: 'Height' },
  ask: 'Type the length, width and height in cm, up to 200 each.', add: 'Add the bag',
  ownLabel: (l: number, w: number, h: number) => `Your bag, ${l} x ${w} x ${h} cm`,
  fits: (ok: boolean) => (ok ? 'Fits by volume.' : 'Too much by volume.'),
  takes: (litres: number, name: string, car: number, share: number) => ` Your bags take about ${litres} L of the ${name}'s ${car} L (${share}%).`,
  tip: (ok: boolean) => (ok ? ' Soft bags fill corners best; hard cases may not use every litre.' : ' Try fewer bags or a bigger car.'),
  presets: () => `Preset sizes: Air Canada's published size limits (${BAG_PRESETS.map((b) => b.label.toLowerCase()).join(', ')}). The luggage space is the measure on this page.`
} as const;
