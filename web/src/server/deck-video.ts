import 'server-only';
import { storage } from '@/integrations/storage';
import { DECK_VIDEO, DECK_VIDEO_TTL, deckVideoUrls, type DeckVideoUrls } from '@/features/deck/video';

/** REQ-239: the deck video's signed links for this visit, or null (no video uploaded, or local storage in development). */
export async function deckVideo(): Promise<DeckVideoUrls | null> {
  const s = await storage().catch(() => null);
  if (!s || s.name === 'local') return null;
  return deckVideoUrls((key) => s.signedDownloadUrl(DECK_VIDEO.bucket, key, DECK_VIDEO_TTL));
}
