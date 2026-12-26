// REQ-1395: the walkthrough film shows real cars. A sample car without a photo of its own is drawn (/sample-photos/studio/
// <shape>/<paint>/<shot>/<MODEL>.svg); here that drawing becomes the public photo of the same model and side, the one anyone
// sees on carmacars.ca. Used by sim-video.mjs through answers.mjs; the app and the site stay as they are.
const API = 'https://carmacars.ca/api/m/v1/book'; const DRAWN = /\/sample-photos\/studio\/[\w-]+\/[\w-]+\/([\w-]+)\/([\w.%-]+)\.svg/g;
const WANT = { side: /left side/i, lead: /left side/i, front: /front view/i, rear: /rear view/i, rear34: /rear left/i, dash: /dashboard/i, seats: /seats/i, wheel: /wheel/i };
const words = (s) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
const read = async (path) => (await (await fetch(`${API}/${path}`, { signal: AbortSignal.timeout(30000) })).json()).data;

export async function carPhotos() {
  const cars = (await read('fleet')).cars.filter((c) => c.cover?.url && !c.cover.placeholder && !c.cover.sample); const at = new Map(); const kept = new Map();
  const car = (name) => { const w = words(name); return cars.find((c) => words(c.model) === w) ?? cars.find((c) => words(`${c.model} ${c.trim ?? ''}`).includes(w)); };
  /** the public address of a drawing's photo, or null (then the drawing stays) */
  const photo = (shot, name) => {
    const key = `${shot}/${name}`;
    if (!at.has(key)) at.set(key, (async () => {
      const c = car(decodeURIComponent(name)); if (!c) return null; if (shot === 'side') return c.cover.url;
      if (!kept.has(c.slug)) kept.set(c.slug, read(`cars/${c.slug}`).then((d) => d.photos ?? [], () => []));
      return (await kept.get(c.slug)).find((p) => WANT[shot]?.test(p.alt ?? ''))?.url ?? c.cover.url;
    })().catch(() => null));
    return at.get(key);
  };
  return {
    async swap(text) {
      const seen = new Map(); for (const m of text.matchAll(DRAWN)) if (!seen.has(m[0])) seen.set(m[0], await photo(m[1], m[2]));
      return seen.size ? text.replace(DRAWN, (all) => (seen.get(all) ? `/sample-photos/film/${encodeURIComponent(seen.get(all))}` : all)) : text;
    },
    /** a photo's bytes, for the app's own request */
    async bytes(url) { const u = decodeURIComponent(url.slice('/sample-photos/film/'.length)); if (!u.startsWith('https://carmacars.ca/storage/v1/object/public/')) return null; const r = await fetch(u, { signal: AbortSignal.timeout(30000) }); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; }
  };
}
