// REQ-844 slice 1: the mobile API routes for public pages and SEO families. Handlers: web/src/server/mobile/handlers-pages.ts.
import { arr, bag, bool, num, obj, oneOf, opt, str } from './shape.ts';
import { bare, get, photo, send } from './route-def.ts';
void [arr, bag, bool, num, obj, oneOf, opt, str, bare, get, photo, send];

export const PAGES_ROUTES = {
  // a public page of the site by its path (?path=/car-rental/suv), as blocks: SEO families and other public pages
  // (web/src/server/mobile/content-seo-a.ts and content-seo-b.ts build them)
  'content.path': get('/pages', 'public'),
  // ---- group A routes
  // ---- end group A
  // ---- group B routes
  // ---- end group B
} as const;

/** What each route of this file answers with. */
export interface PagesResponses {
  'content.path': import('./contract.ts').PageDoc;
  // ---- group A responses
  // ---- end group A
  // ---- group B responses
  // ---- end group B
}
