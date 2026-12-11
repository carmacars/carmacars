import 'server-only';
import type { PageDoc } from '@/features/mobile-api/contract';

// REQ-844 slice 1, group B: public pages of the site by path, as blocks for the app (the same data and words as the
// web page; see content.ts). Answer null for a path this file does not build.
export async function seoPageB(path: string): Promise<PageDoc | null> {
  void path;
  return null;
}
