// REQ-844 slice 1, pages group B: the site paths this group opens natively (as links-pages.ts), each drawn by the
// /p/[...path] screen from the blocks web/src/server/mobile/content-seo-b.ts builds. No imports.
const S = '[a-z0-9]+(?:-[a-z0-9]+)*';
const PATHS: RegExp[] = [
  /^\/accident-help$/, new RegExp(`^/accident-help/(in|insurer|situation)/${S}$`), new RegExp(`^/accident-help/in/${S}/${S}$`),
  /^\/body-shop$/, /^\/detailing$/, new RegExp(`^/(body-shop|detailing)/${S}/${S}$`),
  /^\/chauffeur$/, /^\/chauffeur\/request$/, new RegExp(`^/chauffeur/${S}$`),
  /^\/credit-card-rental-coverage$/, /^\/rent-vs-own$/, new RegExp(`^/rent-vs-own/${S}/${S}/(19|20)\\d\\d(/${S})?$`),
  /^\/services$/, new RegExp(`^/guides/${S}$`), /^\/notes$/, new RegExp(`^/notes/${S}$`),
  /^\/trackers$/, /^\/trackers\/install$/, new RegExp(`^/trackers/install/${S}$`), new RegExp(`^/trackers/${S}$`),
  /^\/turo-problems$/, new RegExp(`^/turo-problems/${S}$`), /^\/rental-software$/,
  /^\/partners\/(body-shops|tow-trucks)$/, /^\/partners\/rental-companies$/, /^\/partners\/rental-companies\/apply$/,
  new RegExp(`^/partners/rental-companies/${S}(/${S})?$`),
  new RegExp(`^/careers/(?!book$|interview$|sales-yes$)${S}(/apply)?$`),
  /^\/place-data$/, /^\/gift-cards$/,
  // /buy at every depth: the makes, the sale hubs, the for-sale twins and the year in a place (app/buy/[[...seg]])
  new RegExp(`^/buy(/${S}){0,6}$`)
];

export function pagesbTarget(path: string, full: string, hash: string): string | null {
  void hash;
  if (!PATHS.some((re) => re.test(path))) return null;
  // the query the page reads (?vehicle= on the chauffeur request, ?from= on the partner application, ?src= on a role)
  const q = full.includes('?') ? full.slice(full.indexOf('?')).split('#')[0] : '';
  return `/p${path}${q}`;
}
