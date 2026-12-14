import '@/styles/deck.css';
import Link from '@/components/Link';
import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf } from '@/server/door';
import { PitchDeck } from '@/features/deck/PitchDeck';
import { PER_CAR } from '@/features/deck/pitch';
import { SearchTraction } from '@/features/deck/SearchTraction';
import { Traction } from '@/features/deck/Traction';
import type { DeckTraction } from '@/features/deck/traction';
import { torontoToday } from '@/lib/dates';
import type { DeckSearch } from '@/features/deck/search';
import { DECK_PAGE } from '@/features/app-words/investor';
import { DeckVideo } from '@/features/deck/DeckVideo';
import { deckVideo } from '@/server/deck-video';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: DECK_PAGE.title, path: '/investor/deck', noindex: true, description: 'The CarmaCars investor presentation, 2026.' });

// The investor deck (r35: the 2026 pitch deck, slide by slide, as responsive HTML; features/deck/pitch.ts): signed-in
// investors while Admin > Investors > Deck has "Show the deck to investors" on (migration 0851 turns it on), and Admins
// always. Everyone else is sent away; the database checks the same (deck_visible). The multiplier is the Admin's figure.
export default async function InvestorDeck() {
  const user = await currentUser();
  if (!user) redirect('/sign-in?next=/investor/deck');
  const roles = await rolesOf(user.id);
  if (!roles.investor && !roles.admin) redirect('/investor/no-access');
  const shown = roles.admin ? true : await door<{ visible: boolean }>(user.id, 'investor_read', 'deck_visible').then((r) => r.visible).catch(() => false);
  if (!shown) {
    return <section className="pt-card" data-testid="deck-closed"><h1 className="d3">{DECK_PAGE.closedTitle}</h1>
      <p>{DECK_PAGE.closedBody} <Link className="link" href="/investor">{DECK_PAGE.closedLink}</Link>.</p></section>;
  }
  const mult = await door<{ settings: { deck_multiplier: number | string } }>(user.id, roles.investor ? 'investor_read' : 'admin_read', roles.investor ? 'deck' : 'investor_deck')
    .then((f) => Number(f.settings.deck_multiplier)).catch(() => PER_CAR.multiplier);
  // r35 part C (1507): the site's Search Console traction (clicks, impressions, indexed pages, the trend)
  // r50 hotfix 2 (5162): monthly active users (website, app) and days rented
  // REQ-239: the narrated video right above the slides, when it is uploaded
  const [search, traction, video] = await Promise.all([door<DeckSearch>(user.id, roles.investor ? 'investor_read' : 'admin_read', 'deck_search').catch(() => null),
    door<DeckTraction>(user.id, roles.investor ? 'investor_read' : 'admin_read', 'deck_traction').catch(() => null), deckVideo()]);
  return <div className="dk-bleed"><h1 className="vh">{DECK_PAGE.title}</h1><DeckVideo v={video} /><PitchDeck multiplier={mult > 0 ? mult : PER_CAR.multiplier} /><Traction t={traction} today={torontoToday()} /><SearchTraction s={search} /></div>;
}
