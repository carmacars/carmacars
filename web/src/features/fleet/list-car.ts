import type { CarRow } from '@/lib/types';

// REQ-318 (Dec 23): what a card or a filter of the Cars page never reads. About 180 cars go to the browser with the page: these
// fields were a third of that data. The type leaves them out, so a card that starts to use one does not compile until it is sent.
const NOT_ON_THE_LIST = ['path', 'canonical_path', 'model_hub_path', 'headline', 'class', 'doors', 'drivetrain', 'luggage', 'home_area', 'taking_requests',
  'weekend_rate_cents', 'weekly_rate_cents', 'monthly_rate_cents', 'multi_day_rate_cents', 'long_term_rate_cents', 'km_allowance_per_day', 'overage_cents_per_km',
  'deposit_cents', 'delivery_fee_cents', 'pickup_fee_cents', 'published_at', 'updated_at', 'year_approximate', 'guideline_rates', 'trend_rank', 'popular'] as const satisfies readonly (keyof CarRow)[];
export type ListCar = Omit<CarRow, (typeof NOT_ON_THE_LIST)[number]>;

export function listCar(c: CarRow): ListCar {
  const out: Partial<CarRow> & Record<string, unknown> = { ...c };
  // not in the type, sent by the database: the page never reads it either
  delete out.sample_photos;
  for (const k of NOT_ON_THE_LIST) delete out[k];
  return out as ListCar;
}
