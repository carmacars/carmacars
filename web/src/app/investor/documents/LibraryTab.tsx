import { door } from '@/server/door';
import { DocumentList, DocumentRow } from '@/components/portal-ui';
import { itemHref, PORTAL_DECK, shownKinds, versionLine, withPortalDeck, type Library } from '@/features/investor/library';
import { DOCS } from '@/features/app-words/investor';

// Documents > Business documents (r50, migration 4300): CarmaCars's business plan, financial forecast, pitch deck, feature
// decks and any other section an Admin adds, each at its latest version with its date. A PDF opens through a short signed
// link made for the signed-in investor (library/[id]); a deck may be a link.
export async function LibraryTab({ userId }: { userId: string }) {
  const lib = await door<Library>(userId, 'investor_read', 'library').catch(() => null);
  const deckShown = await door<{ visible: boolean }>(userId, 'investor_read', 'deck_visible').then((r) => r.visible).catch(() => false);
  const kinds = withPortalDeck(shownKinds(lib), deckShown);
  if (!kinds.length) return <div className="pt-empty" data-testid="investor-library-empty" data-guide="investor-library"><p className="d4">{DOCS.libraryEmptyTitle}</p><p className="muted">{DOCS.libraryEmptyBody}</p></div>;
  return (
    <div className="stack-lg" data-testid="investor-library" data-guide="investor-library">
      {kinds.map((k) => (
        <section key={k.key} className="stack" aria-labelledby={`lib-${k.key}`} data-testid={`library-${k.key}`}>
          <h2 className="pt-section-title" id={`lib-${k.key}`}>{k.label}</h2>
          <DocumentList label={k.label}>
            {k.key === 'pitch_deck' && deckShown && <DocumentRow href={PORTAL_DECK.href} badge={DOCS.badgeDeck} title={<span data-guide="library-item">{PORTAL_DECK.title}</span>} testId="library-item-portal-deck" linkTestId="library-open-portal-deck"
              meta={<><span>{k.label}</span><span>Opens in the portal, slide by slide</span></>} />}
            {k.items.map((i) => (
              <DocumentRow key={i.id} external href={itemHref(i)} badge={i.file_kind === 'link' ? DOCS.badgeDeck : DOCS.badgePdf} title={<span data-guide="library-item">{i.title}</span>} testId={`library-item-${i.id}`} linkTestId="library-open"
                meta={<><span>{k.label}</span><span className="num" data-testid="library-version">{versionLine(i)}</span></>} />
            ))}
          </DocumentList>
        </section>
      ))}
      <p className="small muted">{DOCS.libraryNote}</p>
    </div>
  );
}
