// Moved to app-words (REQ-844: the app reads the same copy). Every import of this path still works.
export * from '../app-words/investor-library.ts';

/** The in-portal 2026 pitch deck (REQ-478): shown first in Pitch deck while the deck is shown to investors, so the deck opens from Documents without an upload. */
export const PORTAL_DECK = { id: 'portal-deck', href: '/investor/deck', title: 'CarmaCars investor presentation 2026' } as const;
export function withPortalDeck(kinds: LibraryKind[], deckShown: boolean): LibraryKind[] {
  if (!deckShown) return kinds;
  const k = kinds.find((x) => x.key === 'pitch_deck');
  return k ? kinds : [...kinds, { key: 'pitch_deck', label: 'Pitch deck', items: [] }];
}
