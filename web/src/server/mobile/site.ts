import 'server-only';
import type { SiteShell } from '@/features/mobile-api/contract';
import { ACCIDENT_BAND, ACCIDENT_HUB, CALL_SUB } from '@/features/accident-help/content';
import { napAddress } from '@/features/seo/business';
import { getHubLinks, getSeoLinks } from '@/features/seo/data';
import { trackerOn } from '@/features/services/data';
import { SOCIAL, waLink } from '@/features/site-pages/nav';
import { getSettings, replyText } from '@/lib/site';
import { openRoles } from '@/server/careers';

// REQ-844: the facts the website's header and footer read (src/app/layout.tsx), for the app's header, menu and footer.
export async function siteShell(): Promise<SiteShell> {
  const [s, links, hubs, roles, tracker] = await Promise.all([getSettings(), getSeoLinks().catch(() => []), getHubLinks(), openRoles(), trackerOn()]);
  const pick = (kind: string) => links.filter((l) => l.kind === kind).map((l) => ({ name: l.name, path: l.path }));
  const nap = napAddress(s);
  return {
    brand: s.brand_name, tagline: s.tagline || null, city: s.city, area: s.service_area,
    phone: s.phone || null, phone_display: s.phone_display || null, whatsapp: s.whatsapp ? waLink(s.whatsapp) : null, email: s.public_email || null,
    hours: [s.opening_hours_text, replyText(s)].filter(Boolean).join('. ') + '.', address: nap.street ? nap.line : null,
    socials: Object.entries(s.social_links ?? {}).filter(([k, v]) => SOCIAL[k] && /^https:\/\//.test(v)).map(([k, v]) => ({ label: SOCIAL[k]!, url: v })),
    careers: roles.length > 0, tracker, uses: pick('use'), places: pick('location'),
    hubs: { places: hubs.places, services: hubs.services, makes: hubs.makes, models: hubs.models },
    accident: { title: ACCIDENT_BAND.title, sub: CALL_SUB, link: ACCIDENT_BAND.link, href: ACCIDENT_HUB }
  };
}
