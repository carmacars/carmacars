import 'server-only';
import { door } from '@/server/door';
import { carChosen, carPasses, readCarChoice, type CarFacts } from '@/features/car-picker/model';
import { fitWords, readWords, wordFacts, wordsRef } from '@/features/car-picker/typed';
import type { LeadList } from '@/features/sales-leads/model';

/** One lead of the whole list (app.lead_cars, 7663): the car it holds, or the words that may name one. */
interface LeadCar { id: string; source: string; own: boolean; car: string | null; text: string }

/** REQ-1356: the Sales lead list with the one car filter over every lead of the list, not only this page of 50. Each lead gets
 *  the car it asks about and whose cars fit it; with a car chosen the database reads only the leads that fit. `skip`: sources
 *  the page shows elsewhere. */
export async function leadsWithCars(read: (q: Record<string, unknown>) => Promise<LeadList>, userId: string, q: Record<string, unknown>, sp: Record<string, string | undefined>, skip: readonly string[] = []): Promise<LeadList> {
  const choice = readCarChoice((n) => sp[n]), chosen = carChosen(choice);
  const [{ cars: named, ...first }, cars] = await Promise.all([read(chosen ? { ...q, cars: true, limit: 1, offset: 0 } : { ...q, cars: true }) as Promise<LeadList & { cars?: LeadCar[] | null }>, door<CarFacts[] | null>(userId, 'ops_read', 'car_index', {})]);
  const index = new Map((cars ?? []).map((c) => [c.id, c] as const));
  const all = (named ?? []).filter((l) => !skip.includes(l.source)).map((l) => {
    const known = !l.own && l.car ? index.get(l.car) : undefined;
    const said = known ? { car: known, fits: [known], say: '' } : readWords(l.text, index);
    const ref = said.car && !l.own ? said.car.id : wordsRef(said.say, l.own);
    return { id: l.id, own: l.own, said, ref, facts: said.car && !l.own ? said.car : wordFacts(ref, index) };
  });
  const kept = chosen ? all.filter((l) => carPasses(l.facts, choice)).map((l) => l.id) : null;
  const d = kept ? await read({ ...q, ids: kept }) : first;
  const by = new Map(all.map((l) => [l.id, l] as const));
  return { ...d, car_refs: all.map((l) => l.ref), ...(kept ? { car_ids: kept } : {}), rows: d.rows.filter((r) => !skip.includes(r.source)).map((r) => {
    const l = by.get(r.id);
    if (!l) return r;
    const name = l.said.car ? [l.said.car.year, l.said.car.make, l.said.car.model].filter(Boolean).join(' ') : l.said.say;
    return { ...r, car_ref: l.ref, vehicle: r.vehicle || name || null, fits: l.own || !l.said.fits.length ? null : fitWords(l.said.fits) };
  }) };
}
