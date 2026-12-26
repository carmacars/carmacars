// REQ-743 (owner, Dec 4 12:20): the Gemini studio. There is no Gemini API key (REQ-661): each car view waiting for an image
// is made in the Gemini app on the owner's subscription. Claude (Claude in Chrome) copies the view's images and words from
// Admin > Gemini studio into Gemini, then pastes the result back; the worker keys it onto the dealership (worker.ts makeR48).
// This file turns a waiting view (public.server_studio_list, migration 5740) into exactly what makeR48 would have sent the
// API: the same images in the same numbered order and the same words (r48Prompt). Pure; tested in studio.test.ts.
import { DEALERSHIP_PLACE, R48_ANGLES, R48_MAX_REFS, isDealership, r48Angle, r48Prompt, type R48Scene } from '../listing/r48.ts';
import { carName, isExterior, type CarFacts } from '../listing/r45.ts';
import { keyFor } from '../listing/studio-gate.ts';
import { studioMovePrompt } from '../listing/marketing-studio.ts';
import { letteringName } from '../car/studio.ts';

export interface StudioRef { bucket: string; path: string; from?: string | null }
export interface StudioItemRow {
  photo_id: string; vehicle_id: string; shot: string; car_rank: number; car: CarFacts | null; slug: string | null;
  why: string | null; reasons: string[] | null;
  input: { refs?: StudioRef[] | null; guide?: string | null; stock?: string | null; feedback?: string[] | null; plate_end?: 'yes' | 'no' | null; car?: CarFacts | null } | null;
}
export interface StudioSource { bucket: 'vehicle-originals' | 'condition-photos' | 'vehicle-public'; path: string; label: string }
export interface StudioItem { photoId: string; vehicleId: string; shot: string; label: string; car: string; slug: string | null; prompt: string; sources: StudioSource[]; refused: string | null }

/** The buckets a source may come from: the car's own photos, its check-in and check-out photos, the site's guides and stock photos. */
/** REQ-841 (owner, Dec 7: "Make sure I never need to repeat these instructions again"): the rules every view meets, listed
 *  above the views on Admin > Gemini studio. A pasted view that breaks one is not pasted: it is made again in Gemini. */
export const STUDIO_RULES: readonly string[] = [
  `Every car gets every view, in this order: ${R48_ANGLES.map((a) => a.label.toLowerCase()).join(', ')}. Never skip a view because the source photos lack it.`,
  'Each view has the sample photo\'s exact camera angle, height and framing, the same on every car. The source photos are almost never at that angle: make the car in that angle from them.',
  'The same car as the source photos: the same paint colour, wheels, trim and badges. Never another car.',
  'No licence plate shows.',
  'Outside views: the car alone on the flat key colour the prompt names; the site puts it on the dealership backdrop.',
  'Wrong angle, colour, wheels or a plate showing: do not paste it. Make it again in Gemini until it is right.',
  'A view that meets every rule is pasted without asking the owner. The site adds the car name and the alt text to each photo and uses the same views on the car page, the home pages and the Marketplace kit.'
];

export const SOURCE_BUCKETS = ['vehicle-originals', 'condition-photos', 'vehicle-public'] as const;
export const isSourcePath = (bucket: string, path: string) =>
  (SOURCE_BUCKETS as readonly string[]).includes(bucket) && /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,300}$/.test(path) && !path.includes('..');

/** REQ-1150: a car's own photo: a private original, a check-in or check-out photo, or a partner car's photo, which is copied
 *  into the public bucket (partners/<car>/..., migration 0147). Other public files are the site's guides and stock photos. */
export const isCarPhoto = (r: StudioRef) => r.bucket !== 'vehicle-public' || r.path.startsWith('partners/');

export const sourceKey = (bucket: string, path: string) => `${bucket}/${path}`;
/** REQ-1150: every file a waiting view would show (its car's photos, the guide and the stock photo), once each. */
export function rowSources(rows: readonly StudioItemRow[]): Array<{ bucket: string; path: string }> {
  const out = new Map<string, { bucket: string; path: string }>();
  for (const r of rows) {
    for (const x of r.input?.refs ?? []) if (x && isSourcePath(x.bucket, x.path)) out.set(sourceKey(x.bucket, x.path), { bucket: x.bucket, path: x.path });
    for (const p of [r.input?.guide, r.input?.stock]) if (p && isSourcePath('vehicle-public', p)) out.set(sourceKey('vehicle-public', p), { bucket: 'vehicle-public', path: p });
  }
  return [...out.values()];
}
/** REQ-1150: the view without the files found missing (dead: "bucket/path"), so its images and words count only readable ones. */
export function readableRow(row: StudioItemRow, dead: ReadonlySet<string>): StudioItemRow {
  if (!dead.size || !row.input) return row;
  const ok = (bucket: string, path: string | null | undefined) => !!path && !dead.has(sourceKey(bucket, path));
  return { ...row, input: { ...row.input,
    refs: (row.input.refs ?? []).filter((x) => x && ok(x.bucket, x.path)),
    guide: ok('vehicle-public', row.input.guide) ? row.input.guide : null,
    stock: ok('vehicle-public', row.input.stock) ? row.input.stock : null } };
}

/** The words and the images of one waiting view, as the API was sent them (worker.ts makeR48, same order and numbering). */
export function studioItem(row: StudioItemRow): StudioItem {
  const shot = row.shot;
  const ext = isExterior(shot);
  const car: CarFacts = row.input?.car ?? row.car ?? {};
  const refs = (row.input?.refs ?? []).filter((r) => r && isSourcePath(r.bucket, r.path) && isCarPhoto(r)).slice(0, R48_MAX_REFS);
  const guide = r48Angle(shot)?.guide && row.input?.guide && isSourcePath('vehicle-public', row.input.guide) ? row.input.guide : null;
  const stock = ext && !refs.length && row.input?.stock && isSourcePath('vehicle-public', row.input.stock) ? row.input.stock : null;
  const stockOnly = !refs.length && !!stock;
  // the earlier refusals (the check's, and the site's gate on a paste) are told to the next try
  const feedback = [...new Set([...(row.input?.feedback ?? []), ...(row.reasons ?? [])])];
  const prompt = r48Prompt({ car, shot, refs: stockOnly ? 0 : refs.length, guide: !!guide, stock: !!stock, feedback, stockOnly,
    plateEnd: row.input?.plate_end ?? null, key: keyFor(car.colour) });
  const own = refs.map((r, i): StudioSource => ({ bucket: r.bucket as StudioSource['bucket'], path: r.path, label: `Image ${i + 1}: ${r.from === 'handover' ? 'check-in photo' : 'car photo'}` }));
  const g = guide ? [{ bucket: 'vehicle-public' as const, path: guide, label: 'composition guide' }] : [];
  const s = stock ? [{ bucket: 'vehicle-public' as const, path: stock, label: 'stock photo of the model' }] : [];
  const ordered = stockOnly ? [...s, ...g] : [...own, ...g, ...s];
  const sources = ordered.map((x, i) => ({ ...x, label: `Image ${i + 1}: ${x.label.replace(/^Image \d+: /, '')}` }));
  return { photoId: row.photo_id, vehicleId: row.vehicle_id, shot, label: r48Angle(shot)?.label ?? shot.replace(/_/g, ' '), car: carName(car), slug: row.slug,
    prompt, sources, refused: row.reasons?.length ? row.why : null };
}

/** The views grouped by car, the cars in the fleet's order and each car's views in the owner's order (as listed). */
export function byCar(items: readonly StudioItem[]): Array<{ vehicleId: string; car: string; slug: string | null; items: StudioItem[] }> {
  const out: Array<{ vehicleId: string; car: string; slug: string | null; items: StudioItem[] }> = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last.vehicleId === it.vehicleId) last.items.push(it);
    else out.push({ vehicleId: it.vehicleId, car: it.car, slug: it.slug, items: [it] });
  }
  return out;
}

// ---------------------------------------------------------------- REQ-743 (5741): Marketplace and social copies
// A marketing copy waiting for the studio (public.server_studio_marketing_list): the same images and words the API was sent
// (worker.ts marketingFromStudio): Image 1 the car's website view, Image 2 the scene's empty place or its photo of the real place.
export interface MarketingStudioRow {
  id: string; vehicle_id: string; scene: string; lifestyle: string | null; note: string | null; car: CarFacts | null; slug: string | null;
  input: { label?: string | null; place?: string | null; reference?: string | null;
    studio?: { path?: string | null; shot?: string | null; cover?: boolean | null; model?: string | null; plate?: string | null; same?: boolean | null; pose?: string | null; outfit?: string | null } | null } | null;
}
export interface MarketingStudioItem { copyId: string; vehicleId: string; car: string; slug: string | null; label: string; scene: string; lifestyle: string | null;
  prompt: string; sources: StudioSource[]; note: string | null }

export function marketingItem(row: MarketingStudioRow): MarketingStudioItem | null {
  const st = row.input?.studio;
  if (!st?.path || !isSourcePath('vehicle-public', st.path)) return null;
  const label = row.input?.label ?? row.scene.replace(/_/g, ' ');
  const scene: R48Scene = { code: row.scene, label, place: row.input?.place ?? null };
  const plate = st.plate && isSourcePath('vehicle-public', st.plate) ? st.plate : null;
  const reference = !plate && row.input?.reference && isSourcePath('vehicle-originals', row.input.reference) ? row.input.reference : null;
  const prompt = studioMovePrompt({ place: isDealership(scene) ? DEALERSHIP_PLACE : (row.input?.place ?? label), label, plate: !!plate, reference: !!reference,
    cover: !!st.cover, scene, name: st.cover && st.model ? letteringName(st.model) : null, pose: st.pose ?? null, outfit: st.outfit ?? null });
  const sources: StudioSource[] = [{ bucket: 'vehicle-public', path: st.path, label: 'Image 1: the car\'s website photo' }];
  if (plate) sources.push({ bucket: 'vehicle-public', path: plate, label: 'Image 2: the empty place' });
  else if (reference) sources.push({ bucket: 'vehicle-originals', path: reference, label: 'Image 2: a photo of the real place' });
  return { copyId: row.id, vehicleId: row.vehicle_id, car: carName(row.car ?? {}), slug: row.slug, label: st.pose ? `${label}, lifestyle (${st.pose})` : label,
    scene: row.scene, lifestyle: row.lifestyle, prompt, sources, note: row.note };
}
