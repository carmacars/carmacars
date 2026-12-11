// REQ-844 slice 1: the site paths this screen group opens natively. path: the path without query, hash or a trailing
// slash; full: the path as linked (with ?query#hash); hash: after #. Answer the app screen's href, or null. No imports.
// Group A: the search page families, drawn by app/p/[...path].tsx from the mobile API's content.path route
// (web/src/server/mobile/content-seo-a.ts builds the same paths).

/** The language codes of the search pages (web/src/features/i18n/catalog.ts LANG_CODES; links-pages.test.ts checks they match). */
export const PAGE_LANGS = ['fr', 'pa', 'zh', 'yue', 'ar', 'ur', 'tl', 'es', 'pt', 'it', 'ta', 'fa', 'ko', 'ru', 'hi', 'gu', 'vi', 'pl'];
const SEG = '[a-z0-9][a-z0-9-]*';
const FAMILIES = [
  `^/car-rental(/${SEG}){0,2}$`, `^/airport-car-rental/${SEG}$`, '^/makes$', '^/places(/[1-9][0-9]{0,5})?$', `^/events(/${SEG})?$`, '^/compare$', `^/rent/${SEG}$`,
  `^/t(/${SEG}){1,7}$`, `^/cars/${SEG}(/${SEG}){1,5}$`
].map((x) => new RegExp(x));
const LANG = new RegExp(`^/(${PAGE_LANGS.join('|')})(/(airport-car-rental|car-rental|events)/${SEG}|/cars(/${SEG}){3,4}|/t(/${SEG}){4,5})?$`);

export function pagesTarget(path: string, full: string, hash: string): string | null {
  void full; void hash;
  return FAMILIES.some((re) => re.test(path)) || LANG.test(path) ? `/p${path}` : null;
}
