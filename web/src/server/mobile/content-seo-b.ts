import 'server-only';
import type { PageDoc } from '@/features/mobile-api/contract';

// REQ-844 slice 1, group B: public pages of the site by path, as blocks for the app (the same data and words as the
// web page; see content.ts). Answer null for a path this file does not build. The builders are in ./seo-b.
export async function seoPageB(full: string): Promise<PageDoc | null> {
  const [path, qs = ''] = full.split('?') as [string, string?];
  const query = new URLSearchParams(qs);
  let m: RegExpExecArray | null;
  if (/^\/accident-help(\/(in|insurer|situation)\/[a-z0-9-]+|\/in\/[a-z0-9-]+\/[a-z0-9-]+)?$/.test(path)) return (await import('./seo-b/pages1')).accidentPage(path);
  if (/^\/turo-problems(\/[a-z0-9-]+)?$/.test(path)) return (await import('./seo-b/pages1')).turoPage(path);
  if (/^\/chauffeur(\/[a-z0-9-]+)?$/.test(path)) return (await import('./seo-b/pages1')).chauffeurPage(path, query);
  if (/^\/partners\/(body-shops|tow-trucks|rental-companies(\/[a-z0-9-]+){0,2})$/.test(path)) return (await import('./seo-b/pages1')).partnersPage(path, query);
  if (path === '/rental-software') return (await import('./seo-b/pages1')).softwarePage();
  if (path === '/place-data') return (await import('./seo-b/pages1')).placeDataPage();
  if (/^\/notes(\/[a-z0-9-]+)?$/.test(path)) return (await import('./seo-b/pages1')).notesPage(path);
  if (/^\/guides\/[a-z0-9-]+$/.test(path)) return (await import('./seo-b/pages1')).guidePage(path);
  if (/^\/careers\/[a-z0-9-]+(\/apply)?$/.test(path)) return (await import('./seo-b/pages1')).careersPage(path, query);
  if (path === '/services') return (await import('./seo-b/pages2')).servicesPage();
  if (path === '/credit-card-rental-coverage') return (await import('./seo-b/pages2')).coveragePage();
  if (path === '/gift-cards') return (await import('./seo-b/pages2')).giftPage();
  if (/^\/trackers(\/[a-z0-9-]+){0,2}$/.test(path)) return (await import('./seo-b/pages2')).trackersPage(path);
  if (/^\/rent-vs-own(\/[a-z0-9-]+){0,4}$/.test(path)) return (await import('./seo-b/pages2')).rentVsOwnPage(path);
  if (path === '/detailing') return (await import('./seo-b/pages2')).servicePage('detailing');
  if (path === '/body-shop') return (await import('./seo-b/pages2')).servicePage('bodyshop');
  if ((m = /^\/(detailing|body-shop)\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(path))) return (await import('./seo-b/hub')).hubPage(m[1] === 'detailing' ? 'detailing' : 'bodyshop', m[2]!, m[3]!);
  if (path === '/buy') return (await import('./seo-b/pages2')).buyIndexPage();
  if ((m = /^\/buy\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(path))) {
    const parts = await (await import('@/features/vehicles/sale-hub')).saleHubParts([m[1]!, m[2]!]);
    if (parts) return (await import('./seo-b/hub')).hubPage('sale', parts.term, parts.place);
  }
  // the for-sale twin of a vehicle page and the year in a place (app/buy/[[...seg]]): group A builds them
  if (/^\/buy(\/[a-z0-9-]+){1,6}$/.test(path)) return (await import('./content-seo-a')).buyVehiclePage(path);
  return null;
}
