import type { PhotoMeta } from './image-meta';

// What the database knows about one stored file (migration photo_file_meta): the car, and which picture of it the file is.
export interface FileFacts {
  year: number | null; make: string; model: string; trim: string | null; colour: string | null;
  kind: 'photo' | 'size' | 'cutout' | 'matte' | 'plate' | 'file';
  /** the view's name ("Side profile") and its code ("side"), when the file is one of the car's views */
  label: string | null; shot: string | null;
  /** place of the photo in the listing (1 based) and the number of photos */
  position: number | null; total: number | null;
  /** the width of a smaller copy */
  width: number | null;
  /** the path in the bucket: the last thing that tells two files of one car apart */
  path: string;
}

const VIEW_WORDS: Record<string, string[]> = {
  side: ['side profile', 'full length', 'doors', 'wheelbase', 'profile shot'],
  lead: ['front three-quarter', 'front corner', 'grille', 'headlights', 'hero angle'],
  front: ['front view', 'grille', 'headlights', 'bumper', 'face on'],
  rear: ['rear view', 'taillights', 'boot', 'rear bumper', 'straight behind'],
  rear34: ['rear three-quarter', 'rear corner', 'taillights', 'boot', 'quarter panel'],
  dash: ['dashboard', 'steering wheel', 'cockpit', 'infotainment', 'driver view'],
  seats: ['front seats', 'interior', 'upholstery', 'cabin', 'seating'],
  wheel: ['wheel detail', 'alloy wheel', 'tyre', 'rim', 'brake caliper'],
  left: ['side profile', 'drive-by', 'full length', 'doors', 'profile shot']
};

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const KIND_WORDS: Record<FileFacts['kind'], string> = {
  photo: 'listing photo', size: 'listing photo, smaller copy', cutout: 'cutout on a clear background', matte: 'drive-off cutout', plate: 'empty showroom background', file: 'photo'
};
const TAILS = ['for rent in Toronto', 'car rental Toronto, Ontario', 'available to rent from CarmaCars', 'rent it by the day, week or month'];

/** Title, description and keywords of one file, from the car AND the file: two files of one car never match, because the
 * view, the kind of file, its place in the listing, its size and its own path all go into the words. */
export function metaFor(f: FileFacts): PhotoMeta {
  const car = [f.year ?? '', f.make, f.model, f.trim ?? ''].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || 'Car';
  const colour = f.colour?.trim() ? f.colour.trim().toLowerCase() : '';
  const view = (f.label ?? (f.shot && VIEW_WORDS[f.shot]?.[0]) ?? 'photo').toLowerCase();
  const words = (f.shot && VIEW_WORDS[f.shot]) || [view];
  const h = hash(f.path);
  const tail = TAILS[h % TAILS.length]!;
  const place = f.position && f.total ? `photo ${f.position} of ${f.total}` : null;
  const size = f.kind === 'size' && f.width ? `${f.width} px wide` : null;
  const title = [car, view, f.kind === 'cutout' || f.kind === 'matte' ? 'cutout' : null, place ? `(${place})` : null, size ? `(${size})` : null].filter(Boolean).join(', ').replace(', (', ' (');
  const description = [
    `${car}${colour ? ` in ${colour}` : ''}: ${view}, ${KIND_WORDS[f.kind]}`,
    [place, size].filter(Boolean).join(', ') || null,
    `${tail}.`,
    `Shows the ${words[1 + (h % Math.max(1, words.length - 1))] ?? words[0]}.`
  ].filter(Boolean).join('. ').replace(/\.\./g, '.').replace(/: \./g, ':');
  const kw = new Set<string>([car, `${f.make} ${f.model}`.trim(), `${f.make} rental`, 'car rental Toronto', 'CarmaCars', ...words.slice(0, 1 + (h % words.length)), view, KIND_WORDS[f.kind]]);
  if (colour) kw.add(`${colour} ${f.model}`.trim());
  if (f.shot) kw.add(`${car} ${view}`);
  kw.add(`photo ref ${h.toString(36)}`); // the file's own token: the last guarantee that no two files of one car match
  return { title, description, keywords: [...kw].filter(Boolean), creator: 'CarmaCars', rights: 'Copyright CarmaCars. All rights reserved.' };
}
