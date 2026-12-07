import { notFound } from 'next/navigation';
import { seoMeta, type Trail } from '@/features/seo/meta';
import { fill } from '@/lib/site';
import { CHAUFFEUR_HUB, OWNER_HUB, chauffeurCityFaq, chauffeurCityLead, chauffeurCityPath, chauffeurCityTitle, chauffeurPath, ownerCityFaq, ownerCityLead, ownerCityPath, ownerCityTitle, ownerPath, resolve } from './content';
import { familyTokens, type PageSpec } from './ChauffeurOwnerPage';

type Kind = 'chauffeur' | 'owner';

/** The page for an address's last part, or a 404. */
export function specFor(kind: Kind, slug: string): PageSpec {
  const r = resolve(kind, slug);
  if (!r) notFound();
  const hub = kind === 'chauffeur' ? CHAUFFEUR_HUB : OWNER_HUB, hubName = kind === 'chauffeur' ? 'Chauffeur service' : 'List your car';
  if ('intent' in r) {
    const i = r.intent, path = kind === 'chauffeur' ? chauffeurPath(i.slug) : ownerPath(i.slug);
    return { kind, path, h1: i.h1, kicker: i.kicker, lead: i.lead, sections: i.sections, faq: i.faq, trail: [['Home', '/'], [hubName, hub], [i.kicker]] satisfies Trail, crumbName: i.h1 };
  }
  const n = r.city.name;
  return kind === 'chauffeur'
    ? { kind, path: chauffeurCityPath(r.city.slug), h1: `Chauffeur service in ${n}`, kicker: `Chauffeur in ${n}`, lead: chauffeurCityLead(n), sections: [{ h: `Book a chauffeur in ${n}`, p: 'Send a request with the vehicle, the date and start time, the hours, and where we pick you up and drop you off. You pay nothing to ask, and we confirm the vehicle and the price before you pay.' }], faq: chauffeurCityFaq(n), trail: [['Home', '/'], [hubName, hub], [`Chauffeur in ${n}`]], crumbName: `Chauffeur service in ${n}` }
    : { kind, path: ownerCityPath(r.city.slug), h1: `List your car for rent in ${n}`, kicker: `List your car in ${n}`, lead: ownerCityLead(n), sections: [{ h: `List your car from ${n}`, p: 'Apply with a short form. We reply within {{ownerReply}} and arrange a call to confirm your fees and registration options. Applying commits you to nothing.' }], faq: ownerCityFaq(n), trail: [['Home', '/'], [hubName, hub], [`List your car in ${n}`]], crumbName: `List your car for rent in ${n}` };
}

export async function metaFor(kind: Kind, slug: string) {
  const spec = specFor(kind, slug), { t } = await familyTokens(kind);
  const r = resolve(kind, slug);
  const title = r && 'intent' in r ? r.intent.title : kind === 'chauffeur' ? chauffeurCityTitle(r && 'city' in r ? r.city.name : '') : ownerCityTitle(r && 'city' in r ? r.city.name : '');
  return seoMeta({ title: fill(title, t), path: spec.path, description: fill(spec.lead, t).slice(0, 158).replace(/\s+\S*$/, '') });
}
