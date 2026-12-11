import 'server-only';
import { buildDepth, parseL100, type DepthText } from '@/features/seo/depth';
import { depthCar, getDepthFacts, getMaintenance, getSpecs } from '@/features/seo/depth-data';
import { money } from '@/lib/format';
import type { CarPage, CarRow } from '@/lib/types';

// release 35 (M): the car page's figures from vehicle_specs (with their sources), the cost to drive 100 km, the
// maintenance estimate when the cost table has the make and segment, and more links (depth.ts). Once for the website's
// car page and the app's (book.car, REQ-844).
export async function carDepth(c: CarPage, similar: CarRow[], places: Array<{ path: string; name: string }>, landing: Array<{ path: string; name: string; kind: string }>): Promise<DepthText> {
  const [df, specs, maint] = await Promise.all([getDepthFacts(), getSpecs(c.make, c.model, c.year), getMaintenance(c.make, c.class)]);
  return buildDepth({ path: c.canonical_path, facts: df, cars: [], omit: ['requirements'],
    vehicle: { name: [c.year, c.make, c.model].filter(Boolean).join(' '), specs: specs.filter((r) => !r.trim || !c.trim || r.trim.toLowerCase() === c.trim.toLowerCase()),
      l100: c.fuel === 'electric' ? null : parseL100(typeof c.specs.consumption === 'string' ? c.specs.consumption : null), maintenance: maint },
    related: { cars: similar.map((x) => ({ href: x.path, label: `${depthCar(x).name}, ${money(x.daily_rate_cents)} a day` })), places: places.slice(0, 8).map((x) => ({ href: x.path, label: `Car rental in ${x.name}` })),
      guides: landing.map((l) => ({ href: l.path, label: l.kind === 'location' ? `Car rental in ${l.name}` : l.name })) } });
}
